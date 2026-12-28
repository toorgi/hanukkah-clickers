/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v5.0 – טייס אוטומטי וקהל גדול)
   קובץ נתונים והגדרות: public/js/data.js
   חושף את האובייקט הגלובלי: window.GameData

   כולל:
   1. שני מצבי משתתפים: קבוצות/בתים (2–20) + מצב יחידים/קהל גדול (עד 250 משתתפים!)
   2. 3 פרופילי טייס אוטומטי מלא למשפחה (AUTOPILOT_PRESETS) + מעבר אוטומטי בין שלבים
   3. 3 מצבי תאורה: 'studio' (אולפן מואר – ברירת מחדל), 'daylight' (אולם מואר), 'obsidian' (כהה)
   4. בידוד מלא לפי חדר (roomCode) ותבנית נקייה ללקוחות ולחדר ההצצה DEMO (3 שאלות בלבד)
   5. שמירה של 100% על חדר הבית 2026 (10 בתי משפחת תורג׳מן וכל 84 השאלות/אתגרים)
   ============================================================================ */

(function () {
    'use strict';

    const DEFAULT_PRIVATE_ROOM = '2026';
    const DEMO_ROOM_CODE = 'DEMO';

    const MIN_HOUSES = 2;
    const MAX_HOUSES = 20;
    const MAX_INDIVIDUALS = 250;
    const MAX_PREVIEW_QUESTIONS = 3;

    const ANIM_SPEED_MAP = {
        fast: 350,
        normal: 600,
        dramatic: 950
    };

    const AUTOPILOT_PRESETS = {
        energetic: {
            id: 'energetic',
            label: '✈️ קצבי (מומלץ!)',
            readDelaySec: 7,
            answerDurationSec: 10,
            revealDurationSec: 4,
            animSpeed: 'normal',
            autoFlow: true,
            autoAdvanceStages: true,
            stageSummaryAutoSec: 10,
            autoBuzzer: true
        },
        relaxed: {
            id: 'relaxed',
            label: '🌿 משפחתי רגוע',
            readDelaySec: 10,
            answerDurationSec: 15,
            revealDurationSec: 5,
            animSpeed: 'dramatic',
            autoFlow: true,
            autoAdvanceStages: true,
            stageSummaryAutoSec: 14,
            autoBuzzer: true
        },
        manual: {
            id: 'manual',
            label: '👆 שליטה ידנית',
            readDelaySec: 8,
            answerDurationSec: 12,
            revealDurationSec: 4,
            animSpeed: 'normal',
            autoFlow: false,
            autoAdvanceStages: false,
            stageSummaryAutoSec: 0,
            autoBuzzer: false
        }
    };

    const AI_TONE_STYLES = [
        { id: 'balanced', label: '🎭 מיקס מאוזן (מומלץ!)' },
        { id: 'sarcastic', label: '😈 עוקצני ומצחיק' },
        { id: 'cynical', label: '😏 ציני-שנון' },
        { id: 'heartwarming', label: '💖 מחבר ומרגש' },
        { id: 'supportive', label: '🎉 מפרגן וחגיגי' }
    ];

    const TEAM_ICON_PALETTE = [
        '👑', '🎶', '📜', '💖', '📚', '✈️', '👨‍🍳', '🤖', '🚴‍♂️', '🏙️',
        '🌟', '🦁', '🎯', '🔥', '🏆', '🎉', '💎', '🚀', '🌈', '🎵'
    ];

    const TEAM_COLOR_PALETTE = [
        '#f59e0b', '#3b82f6', '#10b981', '#ec4899', '#8b5cf6',
        '#06b6d4', '#f97316', '#6366f1', '#14b8a6', '#e11d48',
        '#eab308', '#22c55e', '#0ea5e9', '#a855f7', '#f43f5e',
        '#84cc16', '#d946ef', '#fb923c', '#2dd4bf', '#60a5fa'
    ];

    function deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function detectRoomCodeFromUrl() {
        try {
            const pathMatch = /^\/(?:studio|app)\/([0-9A-Za-z_-]{2,12})\/?$/.exec(window.location.pathname || '');
            if (pathMatch && pathMatch[1]) {
                return pathMatch[1].trim();
            }
            const params = new URLSearchParams(window.location.search || '');
            const qRoom = (params.get('room') || params.get('roomCode') || '').replace(/[^0-9A-Za-z_-]/g, '').trim();
            // חדר 2026 הפרטי נטען אך ורק כשמצוין במפורש בכתובת; ברירת המחדל ללא ?room היא DEMO אוניברסלי
            return qRoom ? qRoom.slice(0, 12) : DEMO_ROOM_CODE;
        } catch (err) {
            return DEMO_ROOM_CODE;
        }
    }

    const ACTIVE_ROOM_CODE = detectRoomCodeFromUrl();
    const IS_PRIVATE_HOME_ROOM = ACTIVE_ROOM_CODE === DEFAULT_PRIVATE_ROOM;
    const IS_DEMO_ROOM = ACTIVE_ROOM_CODE.toUpperCase() === DEMO_ROOM_CODE;

    // שמירת 100% תאימות לאחור במפתחות localStorage לחדר הראשי 2026, ובידוד מלא לכל חדר אחר
    function buildStorageKeys(roomCode) {
        if (roomCode === DEFAULT_PRIVATE_ROOM) {
            return {
                HOUSES: 'hanukkah_v3_houses',
                STAGES: 'hanukkah_v3_stages',
                SETTINGS: 'hanukkah_v3_settings',
                LIT_CANDLES: 'hanukkah_v3_lit_candles',
                PHONES: 'hanukkah_v3_phone_map'
            };
        }
        const suffix = `_room_${roomCode}`;
        return {
            HOUSES: `or_haerua_v5_houses${suffix}`,
            STAGES: `or_haerua_v5_stages${suffix}`,
            SETTINGS: `or_haerua_v5_settings${suffix}`,
            LIT_CANDLES: `or_haerua_v5_lit${suffix}`,
            PHONES: `or_haerua_v5_phones${suffix}`
        };
    }

    const STORAGE_KEYS = buildStorageKeys(ACTIVE_ROOM_CODE);

    function safeGet(key) {
        try {
            const raw = window.localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (err) {
            return null;
        }
    }

    function safeSet(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (err) {
            return false;
        }
    }

    function safeRemove(key) {
        try {
            window.localStorage.removeItem(key);
        } catch (err) {}
    }

    function detectDefaultServerUrl() {
        try {
            if (
                window.location &&
                (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
                window.location.hostname &&
                window.location.hostname !== 'localhost' &&
                window.location.hostname !== '127.0.0.1'
            ) {
                return window.location.origin;
            }
        } catch (err) {}
        return 'https://hanukkah-clickers.onrender.com';
    }

    // =========================================================================
    // 2. מנוע ערכות נושא לאירועים לכל השנה (אוניברסלי כברירת מחדל + תפאורה לפי בחירה)
    // =========================================================================
    const EVENT_PRESETS = {
        universal: {
            id: 'universal',
            label: '✨ אוניברסלי – שעשועון חי לכל אירוע',
            shortLabel: 'אוניברסלי',
            icon: '✨',
            layout: 'festive_grid',
            stageUnitName: 'שלב',
            stageUnitPlural: 'שלבים',
            stageActionVerb: 'פתחו',
            stageDoneTag: 'הושלם ✓',
            unitIcon: '⚡',
            titleDefault: 'אור האירוע',
            subtitleDefault: 'שעשועון קליקרים חי',
            honoreeDefault: 'כוכב הערב',
            greetingBanner: '✨ ברוכים הבאים למשחק החי! ✨',
            homeHeading: 'בחרו שלב וצאו לדרך! ✨',
            shamashTitle: 'השלב הבא',
            accentClass: 'from-blue-700 via-indigo-600 to-amber-500',
            stageCountLabel: '8 שלבים'
        },
        sheva_brachot: {
            id: 'sheva_brachot',
            label: '🥂 שבע ברכות / אירוסין / חתונה',
            shortLabel: 'שבע ברכות',
            icon: '🥂',
            layout: 'festive_grid',
            stageUnitName: 'ברכה',
            stageUnitPlural: 'ברכות',
            stageActionVerb: 'פתחו',
            stageDoneTag: 'הושלם ✓',
            unitIcon: '🥂',
            titleDefault: 'שבע הברכות – המרוץ לשמחה',
            subtitleDefault: 'חוגגים לחתן ולכלה',
            honoreeDefault: 'החתן והכלה',
            greetingBanner: '✨ מזל טוב ושמחה גדולה! ✨',
            homeHeading: 'בחרו שלב בשמחת שבע הברכות! 🥂',
            shamashTitle: 'גביע הברכה',
            accentClass: 'from-amber-200 via-yellow-300 to-rose-300',
            stageCountLabel: '8 שלבים'
        },
        birthday_barmitzvah: {
            id: 'birthday_barmitzvah',
            label: '🎂 יום הולדת / בר מצווה / יום נישואין',
            shortLabel: 'יום הולדת / בר מצווה',
            icon: '🎂',
            layout: 'festive_grid',
            stageUnitName: 'תחנה',
            stageUnitPlural: 'תחנות',
            stageActionVerb: 'צאו ל',
            stageDoneTag: 'נכבש ✓',
            unitIcon: '🎯',
            titleDefault: 'מסלול ציוני הדרך',
            subtitleDefault: 'חוגגים יחד בגדול',
            honoreeDefault: 'בעל השמחה',
            greetingBanner: '🎉 מזל טוב עד 120! 🎉',
            homeHeading: 'בחרו תחנה במסלול החגיגה! 🎂',
            shamashTitle: 'כוכב הערב',
            accentClass: 'from-sky-200 via-amber-300 to-fuchsia-400',
            stageCountLabel: '8 תחנות'
        },
        holidays: {
            id: 'holidays',
            label: '🍷 חגי ישראל (פורים / פסח / סוכות)',
            shortLabel: 'חגי ישראל',
            icon: '🍷',
            layout: 'festive_grid',
            stageUnitName: 'שלב',
            stageUnitPlural: 'שלבים',
            stageActionVerb: 'פתחו',
            stageDoneTag: 'הושלם ✓',
            unitIcon: '✨',
            titleDefault: 'חידון החג הגדול',
            subtitleDefault: 'שמחת חג משפחתית',
            honoreeDefault: 'כוכבי החג',
            greetingBanner: '✨ חג שמח ומבורך! ✨',
            homeHeading: 'בחרו שלב בחידון החג הגדול! 🍷',
            shamashTitle: 'כתר החג',
            accentClass: 'from-emerald-200 via-amber-300 to-orange-400',
            stageCountLabel: '8 שלבים'
        },
        gibush_corporate: {
            id: 'gibush_corporate',
            label: '🏆 שבת גיבוש / ערב צוות / בתי ספר ומוסדות',
            shortLabel: 'גיבוש ומוסדות',
            icon: '🏆',
            layout: 'festive_grid',
            stageUnitName: 'מקצה',
            stageUnitPlural: 'מקצים',
            stageActionVerb: 'התחילו',
            stageDoneTag: 'הושלם ✓',
            unitIcon: '🏆',
            titleDefault: 'המרוץ לגביע',
            subtitleDefault: 'ערב גיבוש ואתגר חי',
            honoreeDefault: 'האלופים',
            greetingBanner: '🏆 שידור חי – המרוץ לגביע! 🏆',
            homeHeading: 'בחרו מקצה תחרותי – המרוץ לגביע! 🏆',
            shamashTitle: 'הגביע הגדול',
            accentClass: 'from-cyan-600 via-emerald-600 to-amber-500',
            stageCountLabel: '8 מקצים'
        },
        hanukkah: {
            id: 'hanukkah',
            label: '🕎 חנוכה – המרוץ לאור',
            shortLabel: 'חנוכה',
            icon: '🕎',
            layout: 'menorah',
            stageUnitName: 'נר',
            stageUnitPlural: 'נרות',
            stageActionVerb: 'הדליקו',
            stageDoneTag: 'הודלק ✓',
            unitIcon: '🕯️',
            titleDefault: 'המרוץ לאור',
            subtitleDefault: 'חגיגת חנוכה משפחתית',
            honoreeDefault: 'כוכבי החג',
            greetingBanner: '✨ חנוכה שמח! ✨',
            homeHeading: 'בחרו נר להדלקה – המרוץ לאור! 🕎',
            shamashTitle: 'השמש הראשי',
            accentClass: 'from-amber-600 via-orange-500 to-yellow-500',
            stageCountLabel: '8 נרות'
        }
    };

    // =========================================================================
    // 3. הגדרות ברירת מחדל v7.0 (תאורה בהירה קבועה + אוניברסלי כברירת מחדל)
    // =========================================================================
    const DEFAULT_SETTINGS = {
        readDelaySec: 8,
        answerDurationSec: 10,
        revealDurationSec: 4,
        animSpeed: 'normal',
        phoneNumber: '077-532-9536',
        phoneExt: '7',
        familyPin: IS_DEMO_ROOM ? '1234' : ACTIVE_ROOM_CODE,
        theme: 'bright',
        bgmVolume: 0.35,
        hostVolume: 1.0,
        meetFallbackUrl: '',
        autoFlow: true,
        autoAdvanceStages: true,
        stageSummaryAutoSec: 10,
        autopilotPreset: 'energetic',
        participantMode: 'teams',
        giantWinnerEnabled: true,
        hostVoiceEnabled: true,
        autoBuzzer: true,
        smartTimersEnabled: true,
        houseVoicesEnabled: true,
        aiRoastsEnabled: true,
        stageBumperEnabled: true,
        cleanTvMode: true,
        serverUrl: detectDefaultServerUrl(),

        // מיתוג ואירוע דינמי (אוניברסלי לכל חדר חדש; חנוכה רק בחדר 2026 או לפי בחירה)
        eventPreset: IS_PRIVATE_HOME_ROOM ? 'hanukkah' : 'universal',
        eventTitle: IS_PRIVATE_HOME_ROOM ? 'המרוץ לאור' : (IS_DEMO_ROOM ? 'אור האירוע – הצצה חיה!' : 'אור האירוע'),
        eventSubtitle: IS_PRIVATE_HOME_ROOM ? 'משפחת תורג׳מן' : (IS_DEMO_ROOM ? 'מצב הדגמה אינטראקטיבי (3 שאלות)' : 'שעשועון קליקרים חי'),
        honoreeName: IS_PRIVATE_HOME_ROOM ? 'נועה' : 'כוכב הערב',
        stageUnitName: IS_PRIVATE_HOME_ROOM ? 'נר' : 'שלב',
        stageUnitPlural: IS_PRIVATE_HOME_ROOM ? 'נרות' : 'שלבים',
        customLogoDataUrl: '',
        commercialMode: !IS_PRIVATE_HOME_ROOM
    };

    // =========================================================================
    // 3B. 8 עולמות צבע יוקרתיים + עקיצות AI
    // =========================================================================
    const CANDLE_THEMES = {
        1: {
            className: 'candle-theme-1',
            icon: '🕵️‍♂️',
            badge: 'שלב 1 • אולפן ספיר בלשי',
            title: 'חימום ושאלות קליקרים!',
            subtitle: 'שאלות מהירות, סיטואציות מפתיעות וסקרי פרגון!'
        },
        2: {
            className: 'candle-theme-2',
            icon: '🎭',
            badge: 'שלב 2 • תיאטרון סגול מלכותי',
            title: 'מה יעשו בסיטואציה?',
            subtitle: 'אמריקאיות מאתגרות • זמן קריאה ומענה מורחב אוטומטית!'
        },
        3: {
            className: 'candle-theme-3',
            icon: '🚨',
            badge: 'שלב 3 • זירת אודם ואדרנלין',
            title: 'אתגר הבאזזר החי!',
            subtitle: 'באזזר מהירות חי – הראשון שלוחץ תופס את הבמה!'
        },
        4: {
            className: 'candle-theme-4',
            icon: '🍲',
            badge: 'שלב 4 • נחושת וזעפרן של המסורת',
            title: 'קיבוץ גלויות ומסורת',
            subtitle: 'טעמים, מנהגים, סבבים ושאלות מפתיעות!'
        },
        5: {
            className: 'candle-theme-5',
            icon: '📚',
            badge: 'שלב 5 • אולם האזמרגד',
            title: 'התקלה לידענים',
            subtitle: 'שאלות חכמות, חידות וטוויסטים מפתיעים!'
        },
        6: {
            className: 'candle-theme-6',
            icon: '🎓',
            badge: 'שלב 6 • ערב גאלה ותעודות אוסקר',
            title: 'תעודות ההסמכה המיוחדות',
            subtitle: 'תעודה אישית ומרגשת לכל קבוצה ומשתתף!'
        },
        7: {
            className: 'candle-theme-7',
            icon: '🎡',
            badge: 'שלב 7 • קרנבל הניאון',
            title: 'גלגל המשימות המרכזי',
            subtitle: 'סיבוב הגלגל + קלף 3D מתהפך ומשימות פרגון!'
        },
        8: {
            className: 'candle-theme-8',
            icon: '👑',
            badge: 'שלב 8 • זהב 24K – הגמר הגדול',
            title: 'בחירת הגמר ופודיום האלופים',
            subtitle: 'מתנה לכל המשתתפים והכרזת אלופי הערב!'
        },
        podium: {
            className: 'candle-theme-podium',
            icon: '🏆',
            badge: 'הגמר הגדול • זהב 24K',
            title: 'פודיום המנצחים הגדול!',
            subtitle: 'האלופים של הערב על הבמה!'
        }
    };

    const HOUSE_ROAST_TEXTS = {
        1: 'אבא ואמא, המיצובישי האדומה חסמה לכם את המקלדת או שאבא אמר "נעעע עזובבב" על השאלה הזו?! קדימה ללחוץ! 😂👑',
        2: 'הדסה ואליאב, אל תדאגו זה רק קליקר – הגבאי לא מבקש פה לעלות חזן! תלחצו מהר ותעלו לצמרת! 😂🎶',
        3: 'שרה ומשה, יותר קל להשיג את ראש הממשלה מלראות אתכם קולעים היום! קדימה, ככה מתחספסים! 😂📜',
        4: 'הודיה, שנים לא ראינו אותך על הלוח!! קדימה, תני קפיצה אחת לצמרת! 😂💖',
        5: 'ישראל מאיר וחנה, הבנדנה נפלה על העיניים או שאתם באמצע להכין מרק?! תעלו חזרה על הלוח! 😂📚',
        6: 'יוסף חיים, אפילו המזכירה האישית שלך אמא לא הצליחה להעיר אותך לשאלה הזו?! וואלה יופי, תן גז מחו״ל! 😂✈️',
        7: 'שלמה יצחק, הפיג׳ו 107 נתקעה בדרך לשאלה או שיצאת לנסיעה לשום מקום?! תחזור ללוח! 😂👨‍🍳',
        8: 'פנחס ומרית, אתם מפספסים?! אפילו ה-AI בהלם מכם עכשיו!! 😂🤖',
        9: 'חווה ושמואל, נגמרה הסוללה באופניים החשמליים או שהלכתם לחפש עוד מצפה?! שאל את ה-AI ותעלו קדימה! 😂🚴‍♂️',
        10: 'אבישג ושמעון, המעלית נעצרה בקומה מינוס 1?! תלחצו למעלה ותטוסו לצמרת! 😂🏙️'
    };

    // =========================================================================
    // 4. קבוצות ברירת מחדל: חדר פרטי (תורג׳מן) מול תבנית מסחרית נקייה / DEMO
    // =========================================================================
    const DEFAULT_HOUSES = [
        { id: 1, name: 'אבא, אמא ונועה', shortName: 'אבא ואמא', icon: '👑', color: '#f59e0b', desc: 'אקספנג, מיצובישי אדומה ומלוכה', score: 0, streak: 0, phones: [] },
        { id: 2, name: 'הדסה ואליאב', shortName: 'הדסה ואליאב', icon: '🎶', color: '#3b82f6', desc: 'ראש כולל, חזן ו-4 ילדים', score: 0, streak: 0, phones: [] },
        { id: 3, name: 'שרה ומשה', shortName: 'שרה ומשה', icon: '📜', color: '#10b981', desc: 'עוגת פירורים, תעודות ו-6 ילדים', score: 0, streak: 0, phones: [] },
        { id: 4, name: 'הודיה', shortName: 'הודיה', icon: '💖', color: '#ec4899', desc: 'לב ענק וחריצות בלי הפסקה', score: 0, streak: 0, phones: [] },
        { id: 5, name: 'ישראל מאיר וחנה', shortName: 'ישראל וחנה', icon: '📚', color: '#8b5cf6', desc: 'כולל, בנדנה ואוזן קשבת + 2', score: 0, streak: 0, phones: [] },
        { id: 6, name: 'יוסף חיים', shortName: 'יוסף חיים', icon: '✈️', color: '#06b6d4', desc: '"וואלה יופי" מחו״ל', score: 0, streak: 0, phones: [] },
        { id: 7, name: 'שלמה יצחק', shortName: 'שלמה יצחק', icon: '👨‍🍳', color: '#f97316', desc: 'שף ופיג׳ו 107', score: 0, streak: 0, phones: [] },
        { id: 8, name: 'פנחס מנחם ומרית', shortName: 'פנחס ומרית', icon: '🤖', color: '#6366f1', desc: 'שף, AI, הפקות ורישיון חדש + 2', score: 0, streak: 0, phones: [] },
        { id: 9, name: 'חווה ושמואל', shortName: 'חווה ושמואל', icon: '🚴‍♂️', color: '#14b8a6', desc: 'הומור, אופניים ומצפים + 1', score: 0, streak: 0, phones: [] },
        { id: 10, name: 'אבישג ושמעון', shortName: 'אבישג ושמעון', icon: '\uD83C\uDFD9\uFE0F', color: '#e11d48', desc: 'בני ברק, מעליות ומעשיות', score: 0, streak: 0, phones: [] }
    ];

    const DEFAULT_COMMERCIAL_TEAMS = [
        { id: 1, name: 'קבוצה 1 • האלופים', shortName: 'קבוצה 1', icon: '\uD83D\uDC51', color: '#f59e0b', desc: '', score: 0, streak: 0, phones: [] },
        { id: 2, name: 'קבוצה 2 • הכוכבים', shortName: 'קבוצה 2', icon: '\uD83C\uDF1F', color: '#3b82f6', desc: '', score: 0, streak: 0, phones: [] },
        { id: 3, name: 'קבוצה 3 • הברקים', shortName: 'קבוצה 3', icon: '\u26A1', color: '#10b981', desc: '', score: 0, streak: 0, phones: [] },
        { id: 4, name: 'קבוצה 4 • המנצחים', shortName: 'קבוצה 4', icon: '\uD83C\uDFC6', color: '#ec4899', desc: '', score: 0, streak: 0, phones: [] },
        { id: 5, name: 'קבוצה 5 • האריות', shortName: 'קבוצה 5', icon: '\uD83E\uDD81', color: '#8b5cf6', desc: '', score: 0, streak: 0, phones: [] },
        { id: 6, name: 'קבוצה 6 • המטאורים', shortName: 'קבוצה 6', icon: '\uD83D\uDE80', color: '#06b6d4', desc: '', score: 0, streak: 0, phones: [] },
        { id: 7, name: 'קבוצה 7 • השמחים', shortName: 'קבוצה 7', icon: '\uD83C\uDF89', color: '#f97316', desc: '', score: 0, streak: 0, phones: [] },
        { id: 8, name: 'קבוצה 8 • היהלומים', shortName: 'קבוצה 8', icon: '\uD83D\uDC8E', color: '#6366f1', desc: '', score: 0, streak: 0, phones: [] }
    ];
    const WHEEL_GROUPS = IS_PRIVATE_HOME_ROOM
        ? {
            houses: {
                id: 'houses',
                label: '🏠 כל הקבוצות / המשתתפים',
                members: []
            },
            men: {
                id: 'men',
                label: '🎩 גלגל הגברים',
                members: ['אבא', 'אליאב', 'משה', 'ישראל מאיר', 'יוסף חיים', 'שלמה יצחק', 'פנחס מנחם', 'שמואל', 'שמעון']
            },
            women: {
                id: 'women',
                label: '👑 גלגל הנשים',
                members: ['אמא', 'הדסה', 'שרה', 'הודיה', 'חנה', 'מרית', 'חווה', 'אבישג', 'נועה']
            }
        }
        : {
            houses: {
                id: 'houses',
                label: '🏠 כל הקבוצות / המשתתפים',
                members: []
            }
        };

    const MEMBER_TO_HOUSE_ID = IS_PRIVATE_HOME_ROOM
        ? {
            'אבא': 1, 'אמא': 1, 'נועה': 1,
            'הדסה': 2, 'אליאב': 2,
            'שרה': 3, 'משה': 3,
            'הודיה': 4,
            'ישראל מאיר': 5, 'חנה': 5,
            'יוסף חיים': 6,
            'שלמה יצחק': 7,
            'פנחס מנחם': 8, 'מרית': 8, 'מירית': 8,
            'חווה': 9, 'שמואל': 9,
            'אבישג': 10, 'שמעון': 10
        }
        : {};

    function getAvailableWheelGroups() {
        return Object.values(WHEEL_GROUPS).map((g) => deepClone(g));
    }

    function resolveHouseIdByMemberName(name) {
        const clean = String(name || '').trim();
        if (!clean) return null;
        if (MEMBER_TO_HOUSE_ID[clean]) return MEMBER_TO_HOUSE_ID[clean];
        const entries = Object.entries(MEMBER_TO_HOUSE_ID);
        for (let i = 0; i < entries.length; i++) {
            if (clean.includes(entries[i][0])) return entries[i][1];
        }
        const matchedHouse = state.houses.find((h) => h.name === clean || h.shortName === clean);
        return matchedHouse ? matchedHouse.id : null;
    }

    // =========================================================================
    // 5A. תבנית שלבים נקייה לחדרי לקוחות ולחדר ההצצה DEMO (ללא מידע פרטי!)
    // =========================================================================
    const DEFAULT_COMMERCIAL_STAGES = [
        {
            id: 1,
            icon: '⚡',
            title: 'שאלות פתיחה והצצה חיה!',
            type: 'quiz',
            color: 'from-blue-600 to-indigo-700',
            items: [
                {
                    id: 'demo_q1',
                    tag: 'שאלת הדגמה #1 • טייס אוטומטי חי',
                    question: 'מה היתרון הכי גדול של אור האירוע לעומת השכרת מזוודת שלטים פיזית?',
                    options: [
                        'אפס משלוחים, עובד גם בטלפון כשר וגם בסמארטפון, וכולם משחקים יחד על הספה!',
                        'צריך להטעין 40 שלטים לילה לפני האירוע',
                        'חייבים לשכור טכנאי צמוד לכל הערב',
                        'אפשר לשחק רק עם 4 משתתפים'
                    ],
                    correct: '1',
                    explanation: 'בול! טלפונים כשרים + שלט חי בסמארטפון + טייס אוטומטי מלא שרץ לבד! 🎉',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 'demo_q2',
                    tag: '⚡ שאלת זהב (×2) • הדגמה #2',
                    question: 'כמה משתתפים יכולים לשחק יחד במקביל באותו חדר באור האירוע?',
                    options: [
                        'עד 6 שחקנים בלבד',
                        'עד 10 שחקנים בלבד',
                        'מ-2 קבוצות משפחתיות ועד 250 משתתפים בודדים במקביל!',
                        'רק מי שנמצא באותה עיר'
                    ],
                    correct: '3',
                    explanation: 'מ-2 קבוצות בסלון ועד 250 משתתפים באולם גדול — עם ניקוד חי ודירוג אישי! ⚡🏆',
                    points: 20,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 'demo_q3',
                    tag: '💖 סקר פרגון (+15 נק׳ לכולם) • הדגמה #3',
                    question: 'לאיזו שמחה או אירוע קרוב הייתם הכי רוצים להרים את כולם עם משחק הקליקרים?',
                    options: [
                        '🥂 שבע ברכות / אירוסין / חתונה',
                        '🎂 יום הולדת / בר מצווה / יום נישואין',
                        '🕎 חנוכה או חג משפחתי מורחב',
                        '🏆 שבת גיבוש / בית ספר / ערב צוות'
                    ],
                    correct: '1',
                    explanation: 'בחירה נהדרת! כל מי שהצביע בסקר קיבל +15 נקודות מתנה! 💖✨',
                    points: 15,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 2,
            icon: '🎭',
            title: 'סיטואציות משפחתיות מצחיקות',
            type: 'quiz',
            color: 'from-purple-600 to-fuchsia-700',
            items: [
                {
                    id: 'comm_s2_q1',
                    tag: 'סיטואציה #1',
                    question: 'כשקובעים מפגש משפחתי בקבוצת הוואטסאפ, כמה זמן לוקח להחליט על תאריך?',
                    options: [
                        'דקה אחת — כולם מסכימים מיד',
                        '50 הודעות, 3 סקרים ובסוף חוזרים לתאריך הראשון!',
                        'אף אחד לא מגיב עד שעה לפני',
                        'מבקשים מה-AI לבחור תאריך'
                    ],
                    correct: '2',
                    explanation: 'קלאסיקה של כל קבוצה משפחתית! 😂📱',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                }
            ]
        },
        {
            id: 3,
            icon: '🚨',
            title: 'זירת הבאזזר המהיר!',
            type: 'buzzer',
            color: 'from-rose-600 to-red-700',
            items: [
                {
                    id: 'comm_s3_q1',
                    tag: 'אתגר באזזר #1',
                    title: 'ברכה בחרוזים ב-15 שניות!',
                    prompt: 'המשתתף שתפס ראשון בבאזזר ממציא תוך 15 שניות ברכה שמחה בת שתי שורות לכוכב הערב!',
                    timerSec: 15,
                    points: 20
                }
            ]
        },
        {
            id: 4,
            icon: '🍲',
            title: 'טעמים, חגים ומסורת',
            type: 'quiz',
            color: 'from-orange-500 to-amber-600',
            items: [
                {
                    id: 'comm_s4_q1',
                    tag: 'טעמים ומסורת #1',
                    question: 'מה המאכל הכי אהוב שפותח כל סעודת חג או שבת משפחתית?',
                    options: ['חלה טרייה וסלטים ביתיים', 'ספינג׳ ומתוקים', 'עוגת גבינה חגיגית', 'כל הטעמים יחד על שולחן אחד!'],
                    correct: '4',
                    explanation: 'העיקר לשבת יחד בשמחה! 🍽️✨',
                    points: 15,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 5,
            icon: '📚',
            title: 'אתגר הידענים והחידות',
            type: 'quiz',
            color: 'from-emerald-600 to-teal-700',
            items: [
                {
                    id: 'comm_s5_q1',
                    tag: 'חידת מחשבה #1',
                    question: 'אם במרוץ אתם עוקפים את המשתתף שנמצא במקום השני — באיזה מקום אתם נמצאים עכשיו?',
                    options: ['במקום הראשון!', 'במקום השני!', 'במקום השלישי!', 'תלוי כמה מהר רצים'],
                    correct: '2',
                    explanation: 'במקום השני! עקפתם את מקום 2 אז תפסתם את מקומו 😄🎯',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                }
            ]
        },
        {
            id: 6,
            icon: '🎓',
            title: 'תעודות ההוקרה של הערב',
            type: 'certificates',
            color: 'from-indigo-600 to-amber-600',
            items: [
                {
                    id: 'comm_s6_q1',
                    tag: '🎓 תעודת כבוד #1',
                    title: 'תעודת "הלב והשמחה של האירוע"',
                    question: 'מוענקת בהערכה ובאהבה לכל מי שבא לשמח, לחייך ולהאיר את האולם הערב!',
                    options: ['כוכב הערב', 'המשפחה היקרה', 'החברים האלופים', 'כל המשתתפים יחד!'],
                    correct: '4',
                    recipient: 'כל המשתתפים היקרים!',
                    explanation: 'מחיאות כפיים סוערות לכולכם — +15 נקודות מתנה! 🎉❤️',
                    points: 15,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 7,
            icon: '🎡',
            title: 'גלגל המשימות המרכזי',
            type: 'wheel',
            color: 'from-pink-600 to-fuchsia-700',
            items: [
                {
                    id: 'comm_s7_t1',
                    tag: '💖 מחמאה מהלב',
                    text: 'לבחור אדם אחד באולם ולומר לו בקול מול כולם דבר אחד מיוחד שמעריכים אצלו!',
                    points: 25
                },
                {
                    id: 'comm_s7_t2',
                    tag: '🎁 מתנת בונוס!',
                    text: 'בונוס חינם! מקבלים +15 נקודות מתנה מיד!',
                    points: 15
                }
            ]
        },
        {
            id: 8,
            icon: '👑',
            title: 'מתנת הגמר ופודיום האלופים',
            type: 'noa',
            color: 'from-amber-400 to-yellow-500',
            bonusPoints: 15,
            choices: [
                {
                    id: 'gift_sweet',
                    icon: '🍰',
                    title: 'מתוק לכולם!',
                    subtitle: 'בונוס +15 נקודות מתנה לכל המשתתפים!'
                },
                {
                    id: 'gift_applause',
                    icon: '🎵',
                    title: 'שיר ומחיאות כפיים!',
                    subtitle: 'בונוס +15 נקודות מתנה לכל המשתתפים!'
                }
            ]
        }
    ];

    // =========================================================================
    // 5B. 8 השלבים המלאים של חדר הבית 2026 (84 פריטים – משפחת תורג׳מן, שמור 100%!)
    // =========================================================================
    const DEFAULT_STAGES = [
        {
            id: 1,
            icon: '🕵️‍♂️',
            title: 'מי במשפחה? (קליקרים!)',
            type: 'quiz',
            color: 'from-blue-600 to-indigo-700',
            items: [
                {
                    id: 's1_q1',
                    tag: 'חלק א׳ • משפט אפיון #1',
                    question: 'מי נוהג לומר "וואלה יופי" על כל דבר שזז?',
                    options: ['שלמה יצחק', 'יוסף חיים', 'אליאב', 'פנחס מנחם'],
                    correct: '2',
                    explanation: 'יוסף חיים! "וואלה יופי" ישירות מחו״ל ✈️😄',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q2',
                    tag: 'חלק א׳ • משפט אפיון #2',
                    question: 'מי מבטל כל ויכוח או עניין מיותר במשפט הקבוע: "נעעע, עזובבב!"?',
                    options: ['אבא היקר', 'משה', 'שמעון', 'ישראל מאיר'],
                    correct: '1',
                    explanation: 'אבא היקר! המלך הבלתי מעורער של "נעעע, עזובבב!" 👑',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q3',
                    tag: 'חלק א׳ • משפט אפיון #3',
                    question: 'מי תופסת את הראש בהלם ושואלת: "מה אתה אמיתי?! לא, אתה לא רציני... נו, רציני?!"?',
                    options: ['הדסה', 'חווה', 'אמא', 'שרה'],
                    correct: '3',
                    explanation: 'אמא כמובן! "מה אתה אמיתי?!" קלאסי 😂✨',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q4',
                    tag: 'חלק א׳ • משפט אפיון #4',
                    question: 'מי שומע שאלה מסובכת (או סתם רוצה לעקוץ את פנחס) וישר זורק: "שאל את ה-AI!"?',
                    options: ['אליאב', 'שמואל', 'שמעון', 'שלמה יצחק'],
                    correct: '2',
                    explanation: 'שמואל! האויב הרשמי של ה-AI במשפחה 🤖🚴‍♂️',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q5',
                    tag: 'חלק א׳ • משפט אפיון #5',
                    question: 'מי פותחת כמעט כל מפגש משפחתי בהתלהבות עם המשפט: "מה איתך, שנים לא ראיתי אותך!"?',
                    options: ['אבישג', 'חנה', 'מרית', 'הודיה'],
                    correct: '4',
                    explanation: 'הודיה האהובה, עם הלב הכי ענק במשפחה! 💖',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q6',
                    tag: 'חלק א׳ • משפט אפיון #6',
                    question: 'מי רואה ילד נופל ומגיב בקור רוח ממאדים במשפט אחד קצר: "כך מתחספסים!"?',
                    options: ['משה', 'אבא', 'אליאב', 'שמואל'],
                    correct: '1',
                    explanation: 'משה! קור רוח ממאדים ושקט נפשי מוחלט 🧊📜',
                    points: 10,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q7',
                    tag: 'חלק ב׳ • שומר החנייה הרשמי',
                    question: 'למי יש רכב אקספנג 7 פלוס חדש, אבל הוא עדיין מחנה את המיצובישי האדומה הישנה בחנייה המוכרת כדי שהשכן לא יחסום?',
                    options: ['שלמה יצחק', 'פנחס מנחם', 'אבא', 'שמעון'],
                    correct: '3',
                    explanation: 'אבא! אקספנג בדרכים ומיצובישי אדומה לשמירת החנייה 🚗👑',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q8',
                    tag: 'חלק ב׳ • הצעת הנישואין השקטה',
                    question: 'מי קיבלה הצעת נישואין דרמטית עם סיפור שלם, לא שמעה מילה בגלל הרעש – ופשוט אמרה "כן! כן!" בלי לדעת מה נאמר?',
                    options: ['שרה', 'הדסה', 'חווה', 'אבישג'],
                    correct: '2',
                    explanation: 'הדסה! ומאז כבר 13 שנה של זוגיות מנצחת 💍😂',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q9',
                    tag: 'חלק ב׳ • המתיחה שלא תישכח',
                    question: 'למי עשו מתיחה בטלפון שכאילו שוטר מורה לו "עצור בצד!" – ונפל לו הלב?',
                    options: ['אליאב', 'ישראל מאיר', 'שמואל', 'משה'],
                    correct: '1',
                    explanation: 'אליאב! מתיחת השוטר שנכנסה לפנתיאון המשפחתי 🚔😂',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q10',
                    tag: 'חלק ב׳ • קו ישיר לראש הממשלה',
                    question: 'את מי יותר קל להשיג – את ראש הממשלה, או אותה בטלפון? (רמז: עוגת הפירורים שלה מנצחת!)',
                    options: ['חנה', 'מרית', 'הדסה', 'שרה'],
                    correct: '4',
                    explanation: 'שרה! עוגת הפירורים מנצחת, והטלפון על מצב מנהלת 📞🍰',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q11',
                    tag: 'חלק ב׳ • המזכירה האישית',
                    question: 'את מי אי אפשר להשיג ישירות בטלפון – אלא רק דרך "המזכירה האישית" שלו (אמא)?',
                    options: ['שלמה יצחק', 'יוסף חיים', 'ישראל מאיר', 'פנחס מנחם'],
                    correct: '2',
                    explanation: 'יוסף חיים! קשר ישיר רק דרך המזכירה האישית אמא ✈️📞',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q12',
                    tag: 'חלק ב׳ • הנסיעות של מוצאי שבת',
                    question: 'מי יוצא במוצאי שבת לנסיעה בפיג׳ו 107 ("קופסת גפרורים") בלי לדעת בכלל לאן – העיקר לנסוע?',
                    options: ['שלמה יצחק', 'יוסף חיים', 'שמעון', 'פנחס מנחם'],
                    correct: '1',
                    explanation: 'שלמה יצחק! מניע את הפיג׳ו 107 ויוצא אל הלא נודע 🚗👨‍🍳',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q13',
                    tag: 'חלק ב׳ • מאסטר-טאסקינג עם בנדנה',
                    question: 'מי משלב בין יום שלם בכולל, לימודי הוראה, הכנת מרק והחלפת טיטולים – ורק חסרה לו בנדנה על הראש?',
                    options: ['פנחס מנחם', 'שמואל', 'ישראל מאיר', 'משה'],
                    correct: '3',
                    explanation: 'ישראל מאיר! מולטי-טאסקינג ברמה עולמית 📚🍲',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q14',
                    tag: 'חלק ב׳ • שקיות של בוטיק',
                    question: 'ממי לקבל שקית בגדים זה אושר אמיתי כי הכול מקופל ומתוקתק כמו בחנות – וגם סוף סוף הוציאה רישיון?',
                    options: ['חנה', 'מרית', 'הדסה', 'אבישג'],
                    correct: '2',
                    explanation: 'מרית! שקיות מתוקתקות כמו בוטיק ורישיון נהיגה חדש 👜🚗✨',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q15',
                    tag: 'חלק ב׳ • יחידת הדיור מול הסוכה',
                    question: 'מי גרה ביחידת דיור כל כך קומפקטית שעדיף היה לגור בסוכה, וכבר מחנכת ילד בן שנה כאילו הוא בן שלוש?',
                    options: ['אבישג', 'הדסה', 'חווה', 'שרה'],
                    correct: '3',
                    explanation: 'חווה! הומור בקטע אחר ויחידת דיור קומפקטית במיוחד ⛺😂',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q16',
                    tag: '⚡ נר הזהב (×2) • הפתעת בני ברק',
                    question: 'מי היא בת הזקונים שלא האמינה בחיים שתגור בבני ברק – ובסוף עברה לגור דווקא שם?',
                    options: ['הודיה', 'חווה', 'מרית', 'אבישג'],
                    correct: '4',
                    explanation: 'אבישג! ניקוד כפול (×2) לכל מי שפגע בהפתעת בני ברק 🏙️✨',
                    points: 15,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 's1_q17',
                    tag: '📊 סקר קהל חי • הרפלקס המקצועי',
                    question: 'מי מסתכל על כל הנכדים שמשתוללים בסלון, ובלב כבר נותן להם ציון התנהגות או מחפש למי להגיד "שב במקום!"?',
                    options: ['אבא המורה', 'פנחס מנחם / מרית', 'שרה המדריכה', 'אליאב ראש הכולל'],
                    correct: '1',
                    explanation: 'העם אמר את דברו! כל בית שהצביע בסקר קיבל +10 נקודות השתתפות ✋📊',
                    points: 10,
                    isGolden: false,
                    isPoll: true
                },
                {
                    id: 's1_q18',
                    tag: 'חלק ב׳ • מועדון ה-VIP של הלא-זמינים',
                    question: 'איזו שלישייה משפחתית אהובה זכתה בצחוק בתואר "מועדון ה-VIP של הטלפונים" — שאליהם מגיעים רק דרך המזכירה האישית (אמא), דרך חברים, או באישור לשכת ראש הממשלה?',
                    options: ['אבא, אליאב ושמעון', 'שרה, יוסף חיים ושלמה יצחק', 'פנחס, ישראל מאיר ושמואל', 'הדסה, חנה ומרית'],
                    correct: '2',
                    explanation: 'שרה, יוסף חיים ושלמה יצחק! אולי קשה לתפוס את שלושתם בשיחת ועידה אחת — אבל כשהם עונים, שווה לחכות לכל שנייה! 📞❤️',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q19',
                    tag: 'חלק ב׳ • צי הרכב המפורסם',
                    question: 'איזו רביעייה משפחתית מחזיקה יחד את כל צי הרכב המפורסם שלנו — האקספנג החדשה, המיצובישי האדומה, הפיג׳ו 107 והאופניים החשמליים?',
                    options: ['אבא, אבא (שוב!), שלמה יצחק ושמואל', 'אליאב, משה, שמעון ופנחס', 'אבא, שלמה יצחק, יוסף חיים וישראל מאיר', 'פנחס, אבא, שמעון ושמואל'],
                    correct: '1',
                    explanation: 'אבא מחזיק גם באקספנג וגם במיצובישי האדומה (כי אמא לא מוכנה להיפטר ממנה!), שלמה על הפיג׳ו 107 ושמואל על האופניים החשמליים! 🚗🚴‍♂️',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q20',
                    tag: 'חלק ב׳ • קרב השפים במטבח',
                    question: 'אם פותחים מחר מסעדת שף משפחתית בשם "תורג׳מן גורמה", מי שני האחים שנכנסים ראשונים לפקד על הסירים והמנות המגרות?',
                    options: ['אליאב ומשה', 'שמואל ושמעון', 'שלמה יצחק ופנחס מנחם', 'יוסף חיים וישראל מאיר'],
                    correct: '3',
                    explanation: 'השפים הרשמיים שלנו — שלמה יצחק ופנחס מנחם! (וישראל מאיר על המרק עם הבנדנה, וכולם זוכים לאכול כמו מלכים!) 👨‍🍳🔥',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's1_q21',
                    tag: '📊 סקר קהל חי • הפסקת חשמל פתאומית!',
                    question: 'פתאום באמצע מסיבת החנוכה נופל החשמל בכל הרחוב! מי הראשון במשפחה שפותר את המשבר ומרים את האווירה תוך 10 שניות?',
                    options: [
                        'אבא — כבר הוציא פנס מסודר ואומר בחיוך: "נעעע עזובבב, יש נרות חנוכה!"',
                        'שמעון — כבר בודק את החשמל והמעלית ועל הדרך מספר מעשייה מרתקת לאור נרות',
                        'פנחס — כבר שואל את ה-AI איך בונים גנרטור מסופגנייה',
                        'אליאב — מתחיל שירה משפחתית סוחפת לאור הנרות שכל הבניין מצטרף אליה'
                    ],
                    correct: '1',
                    explanation: 'הקהל בחר! כל בית שהצביע בסקר קיבל +10 נקודות — כי במשפחת תורג׳מן תמיד יש אור גדול! 💡❤️',
                    points: 10,
                    isGolden: false,
                    isPoll: true
                },
                {
                    id: 's1_q22',
                    tag: '💖 סקר פרגון משפחתי • הרגע שהכי ממלא את הלב',
                    question: 'איזה רגע משפחתי אצל אבא ואמא תמיד ממלא לכם את הלב בהכי הרבה שמחה, חום וגאווה?',
                    options: [
                        'שולחן שבת מלא עד אפס מקום עם דברי תורה, זמירות ואירוח מלכותי',
                        'ערב צחוקים וסיפורים בסלון עד השעות הקטנות של הלילה',
                        'הדלקת נרות חנוכה וחגים כשכל 15 הנכדים מאירים את הבית',
                        'סתם קפיצה קטנה באמצע השבוע לכוס תה, חיבוק ומילה טובה של אבא ואמא'
                    ],
                    correct: '1',
                    explanation: 'כל התשובות מנצחות מהלב! +10 נקודות מתנה לכל בית — אשרינו שזכינו למשפחה כזו! 🕎❤️',
                    points: 10,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 2,
            icon: '🎭',
            title: 'מה יעשו בסיטואציה? (קליקרים!)',
            type: 'quiz',
            color: 'from-purple-600 to-fuchsia-700',
            items: [
                {
                    id: 's2_q1',
                    tag: 'סיטואציה #1 • אבא בכביש המהיר',
                    question: 'אבא נוסע באקספנג 7 פלוס החדשה בדרך לחגיגת חנוכה, ופתאום רוכב אופניים חשמליים עוקף אותו מימין. מה אבא עושה?',
                    options: [
                        'לוחץ גז ומראה לו מה האקספנג יודעת לעשות',
                        'ממשיך לנסוע ברוגע מופתי לפי כל חוקי התנועה, מחייך ואומר: "נעעע, עזובבב!"',
                        'עוצר בצד ובודק אם זה שמואל בדרך לעוד כולל',
                        'מתקשר לאמא לשאול אם המיצובישי האדומה פנויה'
                    ],
                    correct: '2',
                    explanation: 'ב׳! אבא תמיד חוקי, רציונלי ושומר על שלווה של מלך 🚗👑',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q2',
                    tag: 'סיטואציה #2 • אמא והמרפסת הפנויה',
                    question: 'כל הבית מצוחצח כמו ארמון, רובוט הניקיון כבר סיים את הסיבוב שלו, ויש לאמא סוף סוף 20 דקות פנויות לשבת לשתות תה במרפסת. מה קורה בפועל?',
                    options: [
                        'היא יושבת שעה שלמה בנחת בלי לקום',
                        'היא מזמינה משלוח סופגניות מבחוץ כדי לא ללכלך את המטבח',
                        'היא מזהה גרגר אבק דמיוני, יוצאת למרדף ניקיון נוסף ותוך כדי מתכננת שבע ברכות לאירוע הבא!',
                        'היא שוכחת איפה המרפסת'
                    ],
                    correct: '3',
                    explanation: 'ג׳! אמא שואפת לשלמות, תמיד בתנועה, ועוד לא הספיקה לשבת לתה במרפסת ☕👑',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q3',
                    tag: 'סיטואציה #3 • אליאב בבית כנסת חדש',
                    question: 'אליאב מגיע לתפילת מנחה בבית כנסת חדש בשכונה, והגבאי שומע אותו מתפלל בקול תוניסאי איכותי ומתקרב אליו עם חיוך רחב. מה אליאב עושה מיד?',
                    options: [
                        'מתנדב לעלות חזן גם לערבית וגם לשבת הקרובה',
                        'שולף תעודת ראש כולל ומבקש למסור שיעור במקום',
                        'מריח את המלכודת מקילומטר, מסיים בזריזות ומתכנן נתיב מילוט לפני שינצלו אותו לעלות חזן!',
                        'שואל את הגבאי אם הוא מכיר את הכולל הקודם שלו'
                    ],
                    correct: '3',
                    explanation: 'ג׳! אליאב מכיר את הטריק ובורח מבתי כנסת שמנצלים אותו לחזנות 🎶🏃‍♂️',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q4',
                    tag: 'סיטואציה #4 • שלמה יצחק ויוסף חיים בטלפון',
                    question: 'אחד האחים צריך בדחיפות לשאול את שלמה שאלה על מתכון ואת יוסף חיים מתי הוא חוזר מחו״ל. מה הדרך היחידה שבאמת תעבוד?',
                    options: [
                        'לשלוח לשניהם הודעה קצרה – הם עונים תוך דקה',
                        'להפעיל מודיעין: לשלמה מגיעים רק דרך החברים שלו, וליוסף חיים רק דרך המזכירה האישית שלו – אמא!',
                        'לחכות שהם יתקשרו לבד במוצאי שבת',
                        'לשאול את ה-AI איפה הם נמצאים'
                    ],
                    correct: '2',
                    explanation: 'ב׳! קשר ישיר? רק דרך המזכירה האישית אמא והחברים 📞✈️👨‍🍳',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q5',
                    tag: 'סיטואציה #5 • שמואל ומשה ביום חופשי',
                    question: 'לשמואל ולמשה מתפנות שעתיים פנויות אחר הצהריים. איפה הכי סביר שנמצא אותם?',
                    options: [
                        'בקניון מחפשים מתנות לחנוכה',
                        'יושבים יחד ומבקשים מפנחס להכין להם מצגת ב-AI',
                        'על פסגה של איזה מצפה נידח בארץ (אחרי ששמואל טחן עוד סוללה של אופניים חשמליים!)',
                        'שותים תה במרפסת של אמא'
                    ],
                    correct: '3',
                    explanation: 'ג׳! צמד המצפים הבלתי מנוצח של המשפחה 🏔️🔋',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q6',
                    tag: 'סיטואציה #6 • כאב גב קל אצל אמא',
                    question: 'אחד הילדים או הנכדים מתלונן שנתפס לו קצת הגב. איך אמא מגיבה בשנייה הראשונה?',
                    options: [
                        'אומרת לו "כך מתחספסים!" וממשיכה הלאה',
                        'ניגשת אליו, לוחצת בדיוק בנקודה סודית ואומרת: "תלחץ כאן, זה מפרק את האנרגיה!"',
                        'שולחת אותו לשאול את שמעון אם המעלית עובדת',
                        'מציעה לו לצאת לסיבוב בפיג׳ו 107'
                    ],
                    correct: '2',
                    explanation: 'ב׳! מומחית הבריאות, העיסויים ופירוק האנרגיות של המשפחה 💆‍♀️⚡',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q7',
                    tag: 'סיטואציה #7 • שולחן שבת אצל אבא',
                    question: 'באמצע סעודת שבת חגיגית, אבא שם לב שהצלחת של אחד האורחים כמעט ריקה. מה אבא אומר מיד?',
                    options: [
                        '"נעעע, עזובבב, יסתדרו לבד."',
                        '"תביא לו עוד לחם, תמזוג לה!" (ולמחרת ב-6:00 בבוקר: "לקום, יש תפילה!")',
                        '"בוא נעשה הצבעה מי רוצה עוד מנה."',
                        '"חכו רגע, אמא תיכף מוסרת חידוש תורה."'
                    ],
                    correct: '2',
                    explanation: 'ב׳! האירוח המרוקאי המלכותי של אבא בשיאו 🍞🍷👑',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q8',
                    tag: '⚡ נר הזהב (×2) • רגע של מבוכה בסלון',
                    question: 'מישהו במשפחה אמר בטעות משפט מביך ונהייתה שתיקה קטנה בחדר. מי הופכת את כל המבוכה לצחוק מתגלגל תוך 3 שניות?',
                    options: [
                        'חווה! אלופת הפיכת מבוכה לצחוקים בקטע אחר',
                        'משה, עם שיעור הלכה קצר',
                        'רובוט הניקיון של אמא',
                        'שלמה, שבדיוק נסע ולא שמע'
                    ],
                    correct: '1',
                    explanation: 'א׳! חווה תמיד מצילה את האווירה והופכת כל רגע לקומדיה! ניקוד כפול ×2 😂✨',
                    points: 20,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 's2_q9',
                    tag: 'סיטואציה #9 • המשחק הזוגי של פנחס ב-AI',
                    question: 'פנחס מכריז בהתלהבות שבנה עכשיו משחק זוגי חדש בעזרת ה-AI. מה התגובה הראשונה שנשמעת מיד מהכיוון של שמואל?',
                    options: [
                        '"וואו, שלח לי קישור עכשיו — אני מכור לכל מה שקשור ל-AI!"',
                        '"שוב AI?! שאל את ה-AI איזה מצפה פנוי עכשיו בצפון, ובוא נצא לטיול במקום מסכים!"',
                        '"רק בתנאי שאבא המורה נותן למשחק ציון 100."',
                        '"נשמע מעולה, אבל רק אם יש בזה שאלות על מעליות בבני ברק."'
                    ],
                    correct: '2',
                    explanation: 'ב׳! שמואל לא מפספס הזדמנות לעקוץ בחיוך את ה-AI של פנחס ולהעדיף עוד טיול מצפים באוויר הפתוח! 🤖🏔️',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q10',
                    tag: 'סיטואציה #10 • התקלה במעלית בבני ברק',
                    question: 'בדיוק חמש דקות לפני הדלקת נרות אצל אבישג ושמעון בבני ברק, המעלית בבניין משמיעה צפצוף קטן ונעצרת. מה קורה בדקה שאחרי?',
                    options: [
                        'כולם נלחצים ומזמינים מכבי אש',
                        'שמעון מאבחן את התקלה במקצועיות עוד לפני שפתחו את הדלת, ועל הדרך כבר אוסף חומר למעשייה מותחת לשולחן שבת!',
                        'אבישג מחליטה שעוברים חזרה לגור ביחידת דיור בלי מעלית',
                        'שולחים הודעה ליוסף חיים בחו״ל שיעזור מרחוק'
                    ],
                    correct: '2',
                    explanation: 'ב׳! מומחה המעליות ומלך המעשיות של שולחן שבת בפעולה! 🛗📖',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q11',
                    tag: 'סיטואציה #11 • נגמרה הסוללה בדרך למצפה',
                    question: 'משה ושמואל יוצאים לטיול מצפים חדש בצפון, ו-2 קילומטר לפני הפסגה נגמרת לשמואל הסוללה באופניים החשמליים. איך משה מגיב?',
                    options: [
                        'מזמין מונית מיוחדת שתיקח אותם הביתה',
                        'מתקשר לשרה שתשלח להם עוגת פירורים ברחפן',
                        'מביט בו בקור רוח ממאדים, מחייך ואומר: "כך מתחספסים!" — והם ממשיכים לפסגה ברגל!',
                        'מוותר על המצפה והולך לשתות תה במרפסת'
                    ],
                    correct: '3',
                    explanation: 'ג׳! עם הקור רוח של משה והאנרגיה של שמואל — אין פסגה שתישאר לא כבושה! 🏔️🔋',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q12',
                    tag: 'סיטואציה #12 • הצעת הקייטרינג המפתיעה',
                    question: 'מישהו מציע בצחוק בקבוצה המשפחתית: "חבר׳ה, בואו נזמין השנה לחנוכה אוכל מוכן מקייטרינג בלי לבשל כלום!". מה קורה תוך 30 שניות?',
                    options: [
                        'כולם מסכימים מיד בשמחה',
                        'אמא אומרת "מה אתה אמיתי?!", שלמה ופנחס נעלבים בשם עולם השפים, וישראל מאיר כבר מעמיד סיר מרק עם בנדנה!',
                        'אבא מבקש הצעת מחיר מ-3 קייטרינגים שונים',
                        'אליאב מתנדב להיות המלצר הראשי'
                    ],
                    correct: '2',
                    explanation: 'ב׳! במשפחת תורג׳מן האהבה במטבח הביתי והשפים שלנו תמיד מנצחים כל קייטרינג! 🍲👨‍🍳',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's2_q13',
                    tag: '📊 סקר חלום משפחתי • שבת הגיבוש של כל 10 הבתים!',
                    question: 'בעזרת ה׳ כשכל 10 בתי משפחת תורג׳מן יוצאים יחד לשבת גיבוש חלומית — מה יהיה רגע השיא שכולם ידברו עליו בהתרגשות עוד 10 שנים?',
                    options: [
                        'סעודת שבת משותפת עם שירה תוניסאית של אליאב, מעשיות של שמעון ודברי תורה של אבא, משה וישראל מאיר',
                        'משתה שפים מלכותי של אמא, שלמה ופנחס — עם עוגת הפירורים של שרה לקינוח!',
                        'טיול מצפים משפחתי ענק לכל הנכדים בהובלת משה ושמואל (ושיירה של אקספנג, מיצובישי ופיג׳ו 107!)',
                        'ערב צחוקים, הצגות ומשחקים עד אמצע הלילה עם הומור של חווה והודיה וחיבוק ענק ליוסף חיים!'
                    ],
                    correct: '1',
                    explanation: 'כל אחד מאיתנו מביא לשבת הזו את המתנה המיוחדת שלו — +10 נקודות לכל בית, שבעזרת ה׳ נזכה להרבה שבתות שמחות כאלה יחד! 🌟❤️',
                    points: 10,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 3,
            icon: '👨‍🏫',
            title: 'אבא המורה נותן ציון (+ באזזר!)',
            type: 'buzzer',
            color: 'from-rose-600 to-red-700',
            items: [
                {
                    id: 's3_q1',
                    tag: 'אתגר #1 • אתגר ה-15 שניות',
                    title: 'ספירת מלאי – כל 15 הנכדים!',
                    prompt: 'נציג מהקהל צריך למנות בקול את שמות כל 15 הנכדים לפי הסדר – בלי להתבלבל ובלי לדלג על אף אחד! ואבא המורה נותן ציון!',
                    timerSec: 15,
                    points: 20
                },
                {
                    id: 's3_q2',
                    tag: 'אתגר #2 • פנטומימה משפחתית',
                    title: 'הנסיעה של שלמה והאופניים של שמואל',
                    prompt: 'אחד האחים או הגיסים מציג בפנטומימה בלי מילים: "שלמה יוצא במוצאי שבת לנסיעה בפיג׳ו 107 בלי לדעת לאן, בזמן ששמואל עוקף אותו על אופניים חשמליים!"',
                    timerSec: 20,
                    points: 20
                },
                {
                    id: 's3_q3',
                    tag: 'אתגר #3 • חיקוי אולפן',
                    title: '"שוטר, עצור בצד!" או בריחה מחזנות',
                    prompt: 'אליאב (או אחד האחים) צריך לשחזר ב-10 שניות את הרגע של מתיחת השוטר – או את הרגע שבו הוא מתחמק מגבאי שמחפש חזן! אבא נותן ציון!',
                    timerSec: 20,
                    points: 20
                },
                {
                    id: 's3_q4',
                    tag: 'אתגר #4 • שולחן שבת ב-15 שניות',
                    title: 'מעשייה קצרה עם מעלית וסופגנייה',
                    prompt: 'שמעון (או נציג אחר) צריך לשלוף תוך 15 שניות "מעשייה קצרה ומותחת" לשולחן שבת שיש בה גם מעלית וגם סופגנייה! אבא נותן ציון!',
                    timerSec: 15,
                    points: 20
                },
                {
                    id: 's3_q5',
                    tag: 'אתגר #5 • פרסומת בשידור חי',
                    title: 'איש המכירות של השנה!',
                    prompt: 'הנציג שתפס ראשון צריך לעשות ב-15 שניות פרסומת נלהבת ומצחיקה שמוכרת את הפיג׳ו 107 של שלמה (או את האופניים החשמליים של שמואל) במחיר של רכב יוקרה — ואבא המורה נותן ציון!',
                    timerSec: 15,
                    points: 20
                },
                {
                    id: 's3_q6',
                    tag: 'אתגר #6 • שילוב 3 משפטי אבא',
                    title: '"נעעע עזובבב" בסיפור אחד!',
                    prompt: 'הנציג צריך להמציא ב-15 שניות סיפור הגיוני אחד שמשלב בתוכו את שלושת המשפטים הקבועים של אבא: "נעעע עזובבב", "תביא לו עוד לחם" ו-"לקום, יש תפילה!" — אבא נותן ציון!',
                    timerSec: 15,
                    points: 20
                },
                {
                    id: 's3_q7',
                    tag: 'אתגר #7 • תפריט שולחן שבת בזק',
                    title: '6 מאכלים ב-10 שניות!',
                    prompt: 'הנציג צריך למנות בקול תוך 10 שניות לפחות 6 מאכלים או סלטים קבועים משולחן השבת אצל אבא ואמא בלי לגמגם ובלי לחזור על אותו מאכל פעמיים!',
                    timerSec: 10,
                    points: 20
                }
            ]
        },
        {
            id: 4,
            icon: '🍲',
            title: 'קיבוץ גלויות בשמן עמוק (קליקרים!)',
            type: 'quiz',
            color: 'from-orange-500 to-amber-600',
            items: [
                {
                    id: 's4_q1',
                    tag: 'סבב האחים והגיסים • קרב המטוגנים',
                    roundBanner: '🎩 סבב האחים והגיסים! (אליאב, משה, שמואל, שמעון והאחים)',
                    question: 'במשפחה שלנו יש נציגות למרוקו, תוניס, ג׳רבה ועיראק! איזה מאכל חנוכה מטוגן מזוהה עם יהודי עיראק, ואיזה מאכל מטוגן מזוהה עם מרוקו?',
                    options: ['עיראק: סביח | מרוקו: קוסקוס', 'עיראק: זנגולה | מרוקו: ספינג׳', 'עיראק: בקלאווה | מרוקו: פריקסה', 'עיראק: קובה | מרוקו: מופלטה'],
                    correct: '2',
                    explanation: 'בעיראק – זנגולה! ובמרוקו – ספינג׳! באישור השפים שלנו שלמה ופנחס 🍩🍯',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q2',
                    tag: 'סבב האחיות והכלות • מסורת של טעמים',
                    roundBanner: '👑 סבב האחיות והכלות! (אמא, האחיות והכלות חנה ומרית)',
                    question: 'איזה מאכל חגיגי מתוניס ומג׳רבה מטוגן בשמן עמוק, מוגש חם עם טונה, ביצה קשה, תפוח אדמה ולימון כבוש?',
                    options: ['בוריק בביצה', 'בולו תוניסאי', 'פריקסה', 'מעקודה'],
                    correct: '3',
                    explanation: 'פריקסה כמובן! הטעם האמיתי של תוניס וג׳רבה בשמן עמוק 🥖🍋',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q3',
                    tag: '⚡ נר הזהב (×2) • מנהגי העדות בחנוכה',
                    roundBanner: '🌍 שאלת נר הזהב פתוחה לכל הבתים!',
                    question: 'בקהילות צפון אפריקה (מרוקו, תוניס וג׳רבה) ובעיראק – איזה יום מיוחד בתוך ימי החנוכה נהוג לציין בשמחה, מטעמים והודיה על הניסים?',
                    options: ['נר שני בלבד', 'ראש חודש טבת שחל בתוך ימי החנוכה', 'מוצאי שבת שלפני חנוכה', 'עשרה בטבת'],
                    correct: '2',
                    explanation: 'ראש חודש טבת שבתוך ימי החנוכה! מודים לה׳ על הניסים בשמחה! ניקוד כפול ×2 🕯️✨',
                    points: 15,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 's4_q4',
                    tag: 'קרב המתוקים • ספינג׳ מול זנגולה',
                    roundBanner: '🍩 קרב השפים והעדות פתוח לכולם!',
                    question: 'השפים שלנו בודקים בקיאות! מה ההבדל הקלאסי בין ספינג׳ מרוקאי לבין זנגולה עיראקית?',
                    options: [
                        'ספינג׳ אופים בתנור וזנגולה מבשלים במים',
                        'ספינג׳ הוא בצק שמרים אוורירי ורך עם חור במרכז, וזנגולה היא בצק נוזלי שמזולף לספירלה פריכה ונטבל בסירופ סוכר',
                        'זנגולה היא תמיד מלוחה וספינג׳ תמיד מתוק',
                        'אין שום הבדל — רק השם שונה בין העדות'
                    ],
                    correct: '2',
                    explanation: 'ב׳! ספינג׳ אוורירי ממרוקו וזנגולה פריכה בספירלה מעיראק — שני מלכי השמן העמוק! 🍩🍯',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q5',
                    tag: 'השושנה המתוקה של תוניס וג׳רבה',
                    roundBanner: '🌺 מסורת תוניס וג׳רבה – פתוח לכולם!',
                    question: 'איזה מאפה חגיגי ומסורתי של יהודי תוניס וג׳רבה עשוי מרצועת בצק דקה המגולגלת לצורת שושנה, מטוגנת בשמן עמוק וטבולה בסירופ דבש ושומשום?',
                    options: ['מופלטה', 'דֶבְּלָה (שושני דבש תוניסאיות)', 'סמבוסק חומוס', 'מלאווח'],
                    correct: '2',
                    explanation: 'דבלה! שושנת בצק פריכה ומתוקה שמככבת בשמחות ובחנוכה אצל יוצאי תוניס וג׳רבה! 🌺🍯',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q6',
                    tag: 'שאלת מלכודת קולינרית!',
                    roundBanner: '🍲 זהירות ממלכודת השפים – פתוח לכולם!',
                    question: 'שלושה מהמאכלים הבאים הם מאכלים אמיתיים ומסורתיים של העדות שלנו (מרוקו, תוניס, ג׳רבה ועיראק), ואחד הומצא הרגע. איזה מאכל לא באמת קיים?',
                    options: ['פריקסה (תוניס)', 'זנגולה (עיראק)', 'שבקייה (מרוקו)', 'קוסקוס מטוגן ממולא בריבת תות ואבקת סוכר'],
                    correct: '4',
                    explanation: 'ד׳! למרות שעם היצירתיות של השפים שלנו, מי יודע מה ימציאו בחנוכה הבא 😂🍲',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q7',
                    tag: 'סוד שמן הזית',
                    roundBanner: '🫒 הידור מצווה בכל העדות – פתוח לכולם!',
                    question: 'למה לפי ההלכה והמסורת בכל העדות (ובמיוחד בקרב יוצאי צפון אפריקה) שמן זית זך הוא המהודר ביותר להדלקת נר חנוכה?',
                    options: ['כי הוא הכי זול בסופר', 'כי אורו צלול ונמשך יפה אחר הפתילה — וגם כי בו נעשה הנס בבית המקדש!', 'כי הוא נדלק בלי פתילה בכלל', 'כי הוא בוער רק רבע שעה'],
                    correct: '2',
                    explanation: 'ב׳! גם הידור מצווה באור צלול וגם זכר מדויק לנס פך השמן בבית המקדש! 🫒🕯️',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's4_q8',
                    tag: '📊 סקר השולחן המתוק של העדות',
                    roundBanner: '🍯 סקר טעמים מתוק – +10 נק׳ לכל בית שמצביע!',
                    question: 'אצלנו במשפחה כל עדה מביאה טעם של גן עדן! איזה פינוק של חנוכה הכי מנצח אצלכם בלב?',
                    options: [
                        'ספינג׳ מרוקאי חם וטרי עם סוכר',
                        'פריקסה ודבלה של תוניס וג׳רבה',
                        'זנגולה עיראקית פריכה בסירופ דבש',
                        'סופגנייה קלאסית חמה עם ריבה — העיקר לאכול אותה יחד בסלון!'
                    ],
                    correct: '1',
                    explanation: 'איזה קיבוץ גלויות מתוק יש לנו במשפחה! כל בית שהצביע קיבל +10 נקודות מתוקות 🍩🍯❤️',
                    points: 10,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 5,
            icon: '📚',
            title: 'התקלה לרבנים ולידענים (קליקרים!)',
            type: 'quiz',
            color: 'from-emerald-600 to-teal-700',
            items: [
                {
                    id: 's5_q1',
                    tag: 'הלכה למעשה בחנוכה',
                    question: 'מישהו הדליק חנוכייה בנר שלישי והתבלבל והדליק את הנרות מימין לשמאל במקום משמאל לימין – מה הדין?',
                    options: [
                        'לא יצא ידי חובה וחייב לכבות ולהדליק מחדש בברכה',
                        'יצא ידי חובה בדיעבד, כי סדר משמאל לימין הוא לכתחילה כדי לפנות לימין',
                        'חייב להדליק עוד שמש נוסף',
                        'תלוי אם הדליק בשמן זית או בנרות שעווה'
                    ],
                    correct: '2',
                    explanation: 'כן! בדיעבד יצא ידי חובה, כי סדר ההדלקה משמאל לימין הוא לכתחילה כדי לפנות לימין 🕯️📖',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q2',
                    tag: 'חידת נרות מאתגרת',
                    question: 'באיזה יום של חנוכה חוצים בדיוק את מחצית ממספר הנרות הכולל שמדליקים בכל 8 הימים (כולל שמש)?',
                    options: ['בנר הרביעי', 'בנר החמישי', 'בנר השישי', 'בנר השביעי'],
                    correct: '3',
                    explanation: 'בנר השישי! מדליקים 44 נרות עם שמש; בסוף נר חמישי עברו 20 נרות – אז בנר השישי חוצים את ה-22! 🔢🕯️',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q3',
                    tag: 'גימטרייה מהירה',
                    question: 'מהי הגימטרייה המדויקת של המילה "חנוכה" (ח-נ-ו-כ-ה)?',
                    options: ['79', '89', '94', '84'],
                    correct: '2',
                    explanation: '89! (ח=8, נ=50, ו=6, כ=20, ה=5) – בדיוק כמו "מניין" הניסים שלנו ✨',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q4',
                    tag: '⚡ נר הזהב (×2) • מתמטיקה משפחתית',
                    question: 'במשפחה המורחבת שלנו יש 10 בתים, וכל בית מדליק חנוכייה אחת בכל 8 ימי החנוכה (כולל שמש). כמה נרות בסך הכול נדלקים במשפחה לאורך כל החג?',
                    options: ['360 נרות', '400 נרות', '440 נרות', '480 נרות'],
                    correct: '3',
                    explanation: '440 נרות! (44 נרות לחנוכייה × 10 בתים) – אור גדול לכל המשפחה! ניקוד כפול ×2 🕎🔥',
                    points: 20,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 's5_q5',
                    tag: '🔥 הטוויסט הגדול • בית שמאי מול בית הלל! (30 נק׳)',
                    question: 'ידענו ש-10 בתי משפחת תורג׳מן מדליקים יחד 440 נרות בכל החג (כולל שמש) לפי שיטת בית הלל (מוסיף והולך). כמה נרות בסך הכול היו נדלקים במשפחה אילו היינו מדליקים לפי שיטת בית שמאי (פוחת והולך — 8 בלילה הראשון עד 1 באחרון)?',
                    options: ['360 נרות — פחות מבית הלל', '520 נרות — יותר מבית הלל', 'בדיוק 440 נרות — אותו מספר בדיוק, רק בסדר הפוך!', '400 נרות בלבד'],
                    correct: '3',
                    explanation: '440 נרות בדיוק! 1+2+3+4+5+6+7+8 שווה בדיוק ל-8+7+6+5+4+3+2+1! כל הכבוד למי שלא נפל במלכודת! 😂🔢',
                    points: 30,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q6',
                    tag: 'הלכה למעשה • ערב שבת חנוכה!',
                    question: 'בערב שבת שבתוך ימי החנוכה — איזה נרות מדליקים קודם: נרות חנוכה או נרות שבת, ומדוע?',
                    options: [
                        'קודם נרות שבת כי שבת תדירה יותר',
                        'קודם נרות חנוכה ואחר כך נרות שבת — כי בהדלקת נרות שבת מקבלים שבת ואסור להדליק אש לאחריה!',
                        'מדליקים את שניהם בדיוק באותה שנייה',
                        'בערב שבת לא מדליקים נר חנוכה כלל'
                    ],
                    correct: '2',
                    explanation: 'ב׳! תמיד קודם נר חנוכה (עם שמן/נר שיספיקו לחצי שעה אחרי צאת הכוכבים) ורק אחר כך נרות שבת! 🕯️✨',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q7',
                    tag: 'התקלה הלכתית • הרואה נר חנוכה בחלון',
                    question: 'מישהו הולך ברחוב בערב חנוכה ורואה חנוכייה דולקת בחלון של השכן, אבל בביתו הוא עצמו (או בני ביתו) עומדים להדליק מאוחר יותר. האם הוא מברך ברכת "שעשה ניסים" על הראייה?',
                    options: [
                        'כן, חייב לברך על כל חנוכייה שרואה',
                        'לא! ברכת "הרואה" נתקנה רק למי שאין לו אפשרות להדליק ואין מי שמדליק עליו בביתו',
                        'מברך רק אם יש בחנוכייה 8 נרות',
                        'מברך רק על שמן זית'
                    ],
                    correct: '2',
                    explanation: 'ב׳! ברכת הרואה היא רק למי שלא מדליק ואין מדליקים עליו בביתו — תשובה של ראשי כוללים! 📖👑',
                    points: 20,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's5_q8',
                    tag: 'הסוד של ראשי התיבות "חנוכה"',
                    question: 'לפי אחד מפירושי ראשי התיבות המפורסמים ביותר למילה "חֲנוּכָּה" (ח-נ-ו-כ-ה), מה מסתתר בחמש האותיות?',
                    options: ['ח׳ נרות והלכה כבית הלל!', 'חג נרות וכל השמן', 'חנוכת נר וכל הבית', 'חורף נעים וכיף הערב'],
                    correct: '1',
                    explanation: 'א׳! ח׳ נרות והלכה כבית הלל — יופי של דבר תורה לשולחן חנוכה! 🕎✨',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                }
            ]
        },
        {
            id: 6,
            icon: '🎓',
            title: 'תעודות ההסמכה המשפחתיות (קליקרים!)',
            type: 'certificates',
            color: 'from-indigo-600 to-amber-600',
            items: [
                {
                    id: 's6_q1',
                    tag: '🎓 תעודה #1 מתוך 13',
                    title: 'תעודת "המלוכה, האקספנג והמיצובישי האדומה"',
                    question: 'מלך הנסיעות הרגועות והאירוח המלכותי, יחד עם מלכת הבית, הבריאות, חידושי התורה וניצחון רובוט הניקיון!',
                    options: ['אבא ואמא היקרים', 'הדסה ואליאב', 'שרה ומשה', 'פנחס מנחם ומרית'],
                    correct: '1',
                    recipient: 'אבא ואמא היקרים',
                    explanation: 'מוענקת בגאווה ובאהבה לאבא ואמא היקרים! 👑🚗❤️',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q2',
                    tag: '🎓 תעודה #2 מתוך 13',
                    title: 'תעודת "חזנות בהימלטות ורישיון נהיגה באקסטרים"',
                    question: 'ראש כולל חד ותוניסאי אמיתי שבורח מגבאים, יחד עם מארחת התה הקלילה שאמרה "כן! כן!" על עיוור וכבר עשתה לרכב מבחן אומץ!',
                    options: ['שרה ומשה', 'הדסה ואליאב', 'ישראל מאיר וחנה', 'חווה ושמואל'],
                    correct: '2',
                    recipient: 'הדסה ואליאב',
                    explanation: 'מוענקת בגאווה להדסה ואליאב! 🎶🚗☕',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q3',
                    tag: '🎓 תעודה #3 מתוך 13',
                    title: 'תעודת "אוסף התעודות, עוגת הפירורים והבית השני"',
                    question: 'קור רוח ממאדים עם קיר שלם של תעודות רבנות, יחד עם הבית השני של כולנו, הומור עד השעות הקטנות ועוגת פירורים מנצחת (בתנאי שתענו לטלפון!).',
                    options: ['הדסה ואליאב', 'פנחס מנחם ומרית', 'שרה ומשה', 'אבישג ושמעון'],
                    correct: '3',
                    recipient: 'שרה ומשה',
                    explanation: 'מוענקת בגאווה לשרה ומשה! 📜🍰📞',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q4',
                    tag: '🎓 תעודה #4 מתוך 13',
                    title: 'תעודת "מאסטר הכולל והבנדנה + האוזן הקשבת הרשמית"',
                    question: 'שילוב מנצח של לימוד תורה, הוראה, מרק וטיטולים בסטייל, יחד עם חריצות אינסופית ואוזן קשבת לכל הסיפורים!',
                    options: ['חווה ושמואל', 'אבישג ושמעון', 'פנחס מנחם ומרית', 'ישראל מאיר וחנה'],
                    correct: '4',
                    recipient: 'ישראל מאיר וחנה',
                    explanation: 'מוענקת בגאווה לישראל מאיר וחנה! 📚🍲💖',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q5',
                    tag: '🎓 תעודה #5 מתוך 13',
                    title: 'תעודת "הפקות AI ללא גבולות ושקיות מתוקתקות"',
                    question: 'שף, מורה, מפיק ויוצר משחקים עם עוזר AI צמוד – יחד עם מורה מסורה, רישיון נהיגה חדש ושקיות בגדים מסודרות כמו בוטיק!',
                    options: ['פנחס מנחם ומרית', 'שלמה ויוסף חיים', 'ישראל מאיר וחנה', 'הדסה ואליאב'],
                    correct: '1',
                    recipient: 'פנחס מנחם ומרית',
                    explanation: 'מוענקת בגאווה לפנחס מנחם ומרית! 🤖👨‍🍳👜',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q6',
                    tag: '🎓 תעודה #6 מתוך 13',
                    title: 'תעודת "אלופי המצפים, הסוללות והסטנדאפ הביתי"',
                    question: 'תפרחניק עמקן שטוחן בטריות של אופניים חשמליים בדרך למצפים, יחד עם אלופת ההומור שהופכת כל מבוכה לצחוק (ומחנכת בן שנה כאילו הוא בן שלוש)!',
                    options: ['שרה ומשה', 'חווה ושמואל', 'אבישג ושמעון', 'הדסה ואליאב'],
                    correct: '2',
                    recipient: 'חווה ושמואל',
                    explanation: 'מוענקת בגאווה לחווה ושמואל! 🚴‍♂️🏔️😂',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q7',
                    tag: '🎓 תעודה #7 מתוך 13',
                    title: 'תעודת "הפתעת בני ברק, מעליות וסיפורי שולחן שבת"',
                    question: 'בת הזקונים המוכשרת שלא האמינה שתגור בבני ברק, יחד עם איש המעליות החד ומלך המעשיות של שולחן שבת!',
                    options: ['הודיה', 'חווה ושמואל', 'אבישג ושמעון', 'ישראל מאיר וחנה'],
                    correct: '3',
                    recipient: 'אבישג ושמעון',
                    explanation: 'מוענקת בגאווה לאבישג ושמעון! 🏙️🛗✨',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q8',
                    tag: '🎓 תעודה #8 מתוך 13',
                    title: 'תעודת "לב ענק וחריצות בלי מעצורים"',
                    question: 'עובדת ללא הפסקה, אהובה על כל המשפחה – ומקבלת מכולנו ברכה גדולה שבקרוב ממש נרקוד בשמחה שלה!',
                    options: ['הודיה האהובה', 'נועה האהובה', 'אבישג ושמעון', 'חווה ושמואל'],
                    correct: '1',
                    recipient: 'הודיה האהובה',
                    explanation: 'מוענקת באהבה ענקית להודיה האהובה שלנו! 💖🎉',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q9',
                    tag: '🎓 תעודה #9 מתוך 13',
                    title: 'תעודת "שף הפיג׳ו 107 והנוסע המתמיד מחו״ל"',
                    question: 'האחד מגרה את כולם במנות ונוסע במוצ״ש לשום מקום, והשני שולח "אשת חיל" מחו״ל ומרגש את אמא עד דמעות – ושניהם בלתי ניתנים להשגה!',
                    options: ['פנחס וישראל מאיר', 'שלמה יצחק ויוסף חיים', 'שמואל ומשה', 'אליאב ושמעון'],
                    correct: '2',
                    recipient: 'שלמה יצחק ויוסף חיים',
                    explanation: 'מוענקת בגאווה לשלמה יצחק ויוסף חיים! 👨‍🍳✈️🚗',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q10',
                    tag: '⚡ תעודת נר הזהב (×2) • #10 מתוך 13',
                    title: 'תעודת "אלופת ההדלקה והשמחה"',
                    question: 'השמש הרשמית של הערב – מביאה הכי הרבה אור, חיוך ואהבה לכל המשפחה!',
                    options: ['אמא המלכה', 'הודיה', 'נועה האהובה שלנו!', 'אבישג'],
                    correct: '3',
                    recipient: 'נועה האהובה שלנו!',
                    explanation: 'מוענקת בגאווה ובאהבה ענקית לנועה האהובה שלנו! מחיאות כפיים! 💖🌟',
                    points: 25,
                    isGolden: true,
                    isPoll: false
                },
                {
                    id: 's6_q11',
                    tag: '🎓 תעודת בונוס #11 • דור העתיד של החנוכייה!',
                    title: 'תעודת "חמישה-עשר האורות של משפחת תורג׳מן"',
                    question: 'ממלאים את הבית בשמחה, רעש חיובי, סביבונים, סופגניות והכי הרבה נחת לאבא ולאמא — ואבא המורה אפילו לא צריך להוציא אותם ללוח!',
                    options: ['השכנים מהבניין ממול', 'כל 15 הנכדים האלופים שלנו!', 'רובוט הניקיון של אמא', 'נהגי האוטובוס של בני ברק'],
                    correct: '2',
                    recipient: 'כל 15 הנכדים האלופים שלנו!',
                    explanation: 'מוענקת באהבה ובנחת לכל 15 הנכדים האלופים שלנו! מחיאות כפיים סוערות! 🎉🌟',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q12',
                    tag: '🎓 תעודת בונוס #12 • מועדון ה-VIP האהוב',
                    title: 'תעודת "שווים כל המתנה על הקו!"',
                    question: 'כדי לקבוע איתם שיחת טלפון של שתי דקות צריך לפעמים לעבור דרך המזכירה האישית, חברים קרובים או אישור מלשכת ראש הממשלה — אבל כשהם מגיעים, הלב של כולנו מתמלא באור ושמחה!',
                    options: ['אבא, אליאב ושמעון', 'שרה, יוסף חיים ושלמה יצחק!', 'פנחס, ישראל מאיר וחנה', 'חווה, שמואל והודיה'],
                    correct: '2',
                    recipient: 'שרה, יוסף חיים ושלמה יצחק!',
                    explanation: 'מוענקת בצחוק ובאהבה גדולה לשרה, יוסף חיים ושלמה יצחק! 📞😂❤️',
                    points: 15,
                    isGolden: false,
                    isPoll: false
                },
                {
                    id: 's6_q13',
                    tag: '🏆 תעודת סיום מרגשת #13 • סקר הוקרה (+15 נק׳ לכולם!)',
                    title: 'תעודת "משפחה אחת, לב אחד, אור אחד גדול!"',
                    question: 'על הפרגון, העזרה ההדדית, החיבור המיוחד בין האחים, הגיסים והכלות, והשמחה שכל אחד ואחת מביאים לבית של אבא ואמא — מה לדעתכם הכוח הסודי הכי גדול של משפחת תורג׳מן?',
                    options: [
                        'האהבה, הכבוד והחיבוק שאבא ואמא נותנים לכל אחד ואחת',
                        'ההומור, הצחוקים והיכולת לשמוח יחד מכל הלב',
                        'העזרה ההדדית והלב הפתוח של כל 10 הבתים בכל שעה',
                        'הקשר החזק שלא ננתק לעולם — גם מבני ברק ועד חוץ לארץ!'
                    ],
                    correct: '1',
                    recipient: 'כל 10 בתי משפחת תורג׳מן!',
                    explanation: 'תעודת ההצטיינות הזו שייכת לכולכם יחד! כל הבתים קיבלו +15 נקודות — כי אצלנו כל אחד הוא אור מיוחד! 🕎🏆❤️',
                    points: 15,
                    isGolden: false,
                    isPoll: true
                }
            ]
        },
        {
            id: 7,
            icon: '🎡',
            title: 'גלגל המשימות של נועה',
            type: 'wheel',
            color: 'from-pink-600 to-fuchsia-700',
            items: [
                { id: 's7_t1', tag: 'מחמאה מרגשת לאמא', text: 'לומר מחמאה מרגשת לאמא – ברמה שגורמת לה לדמעות של התרגשות כמו מחמאה של יוסף חיים!', points: 20 },
                { id: 's7_t2', tag: 'משימת החיקוי', text: 'לחקות משפט קבוע של אבא ("נעעע עזובבב / לקום בשש") או של אמא ("מה אתה אמיתי?!") – הקהל שופט!', points: 20 },
                { id: 's7_t3', tag: 'חיוך לנועה!', text: 'למחוא כפיים בהתלהבות, לשיר קטע קצר או לעשות פרצוף מצחיק כדי לגרום לנועה לחייך – בונוס 25 נקודות מיד!', points: 25 },
                { id: 's7_t4', tag: 'מצפה חדש בארץ', text: 'להמליץ למשה ושמואל על מצפה חדש בארץ שהם עדיין לא היו בו (או להמציא שם של מצפה משכנע)! 🏔️', points: 20 },
                { id: 's7_t5', tag: 'שיר חנוכה בשמחה', text: 'לשיר יחד שורה משיר חנוכה בקול רם ושמח – בלי שאליאב יברח מהחזנות! 🎶', points: 20 },
                { id: 's7_t6', tag: 'משימת "שאל את ה-AI"', text: 'לספר תוך 10 שניות זיכרון ילדות מצחיק מהבית של אבא ואמא בלי להיעזר בפנחס וב-AI!', points: 20 },
                { id: 's7_t7', tag: '🎁 מתנה מנועה!', text: 'מתנה מנועה! מקבלים 15 נקודות בונוס חינם בלי לעשות כלום! 🎁', points: 15 },
                { id: 's7_t8', tag: 'משימת סביבון!', text: 'משימת נכדים: אחד הילדים (או ההורה) מסתובב כמו סביבון 5 שניות!', points: 20 },
                { id: 's7_t9', tag: 'מהדורת חדשות מהחנייה', text: 'לדווח ב-15 שניות בקול של קריין חדשות רציני במיוחד על "דרמה גדולה ברחוב: המיצובישי האדומה של אבא שוב תפסה את החנייה האסטרטגית!" 📺🚗', points: 20 },
                { id: 's7_t10', tag: 'שובר-השיניים של חנוכה', text: 'להגיד 3 פעמים ברצף מהר בלי להתבלבל: "שמונה נרות שמן זית זך בחנוכיית משפחת תורג׳מן!" 🕯️👅', points: 20 },
                { id: 's7_t11', tag: 'חרוז ב-10 שניות!', text: 'להמציא על המקום ברכת חנוכה בת שתי שורות שמתחרזת עם המילה "תורג׳מן" או "סופגנייה" — מחיאות כפיים מהסלון מזכות ב-20 נקודות! 🎤🍩', points: 20 },
                { id: 's7_t12', tag: 'אתגר בלי האות מ׳!', text: 'לספר ב-10 שניות מה הכי אוהבים בחג החנוכה בלי להשתמש בכלל באות מ׳ (אסור להגיד "משפחה", "שמן", "סופגניות עם ריבה", "מרוקו"...)! 😂🎯', points: 25 },
                { id: 's7_t13', tag: '💖 משימת הפרגון המנצחת', text: 'לבחור אדם אחד שנמצא עכשיו בסלון (או באח בחו״ל) ולהגיד לו בקול מול כולם דבר אחד טוב ומיוחד שבאמת מעריכים ואוהבים אצלו — מחיאות הכפיים של כולם מזכות מיד ב-25 נקודות! 👏❤️', points: 25 }
            ]
        },
        {
            id: 8,
            icon: '👑',
            title: 'הבחירה של נועה ופודיום',
            type: 'noa',
            color: 'from-amber-400 to-yellow-500',
            bonusPoints: 15,
            choices: [
                { id: 'sufganiya', icon: '🍩', title: 'סופגנייה מתוקה!', subtitle: 'בונוס +15 נקודות מתנה לכל הקבוצות!' },
                { id: 'song', icon: '🎵', title: 'שיר ומחיאות כפיים!', subtitle: 'בונוס +15 נקודות מתנה לכל הקבוצות!' }
            ]
        }
    ];

    // =========================================================================
    // 6. מצב פעיל בזיכרון, גישת DEMO ומעקב אנליטיקה
    // =========================================================================
    const state = {
        houses: [],
        stages: [],
        settings: {},
        litCandles: [],
        stageSnapshots: {},
        stageFastest: {},
        roomMeta: {
            roomCode: ACTIVE_ROOM_CODE,
            isPrivateHome: IS_PRIVATE_HOME_ROOM,
            isDemo: IS_DEMO_ROOM,
            paid: IS_PRIVATE_HOME_ROOM,
            previewOnly: IS_DEMO_ROOM,
            maxPreviewQuestions: MAX_PREVIEW_QUESTIONS,
            previewQuestionsPlayed: 0
        },
        roastTracker: {
            questionCounter: 0,
            lastRoastQuestion: -10,
            missStreakByHouse: {},
            lastRoastedAtByHouse: {}
        }
    };

    function countWords(text) {
        const clean = String(text || '').trim();
        if (!clean) return 0;
        return clean.split(/\s+/).filter(Boolean).length;
    }

    function getEventPresets() {
        return Object.values(EVENT_PRESETS).map((p) => deepClone(p));
    }

    function getAutopilotPresets() {
        return Object.values(AUTOPILOT_PRESETS).map((p) => deepClone(p));
    }

    function applyAutopilotPreset(presetId) {
        const preset = AUTOPILOT_PRESETS[presetId];
        if (!preset) return state.settings;
        return saveSettings({
            autopilotPreset: preset.id,
            readDelaySec: preset.readDelaySec,
            answerDurationSec: preset.answerDurationSec,
            revealDurationSec: preset.revealDurationSec,
            animSpeed: preset.animSpeed,
            autoFlow: preset.autoFlow,
            autoAdvanceStages: preset.autoAdvanceStages,
            stageSummaryAutoSec: preset.stageSummaryAutoSec,
            autoBuzzer: preset.autoBuzzer
        });
    }

    function getActiveEventPreset() {
        const fallbackId = IS_PRIVATE_HOME_ROOM ? 'hanukkah' : 'universal';
        const id = (state.settings && state.settings.eventPreset) || fallbackId;
        return deepClone(EVENT_PRESETS[id] || EVENT_PRESETS[fallbackId] || EVENT_PRESETS.universal);
    }

    function getEventBranding() {
        const preset = getActiveEventPreset();
        const s = state.settings || DEFAULT_SETTINGS;
        return {
            preset,
            eventPreset: preset.id,
            eventTitle: String(s.eventTitle || preset.titleDefault).trim() || preset.titleDefault,
            eventSubtitle: String(s.eventSubtitle || preset.subtitleDefault).trim() || preset.subtitleDefault,
            honoreeName: String(s.honoreeName || preset.honoreeDefault).trim() || preset.honoreeDefault,
            stageUnitName: String(s.stageUnitName || preset.stageUnitName).trim() || preset.stageUnitName,
            stageUnitPlural: String(s.stageUnitPlural || preset.stageUnitPlural).trim() || preset.stageUnitPlural,
            customLogoDataUrl: String(s.customLogoDataUrl || '').trim(),
            commercialMode: Boolean(s.commercialMode)
        };
    }

    function applyEventPreset(presetId, options = {}) {
        const preset = EVENT_PRESETS[presetId];
        if (!preset) return getEventBranding();

        const update = {
            eventPreset: preset.id,
            stageUnitName: preset.stageUnitName,
            stageUnitPlural: preset.stageUnitPlural,
            commercialMode: !IS_PRIVATE_HOME_ROOM || preset.id !== 'hanukkah'
        };

        if (options.applyDefaultTexts !== false) {
            update.eventTitle = options.eventTitle || preset.titleDefault;
            update.eventSubtitle = options.eventSubtitle || preset.subtitleDefault;
            update.honoreeName = options.honoreeName || preset.honoreeDefault;
        }

        saveSettings(update);
        return getEventBranding();
    }

    function getStageTheme(stageId) {
        if (stageId === 'podium') return deepClone(CANDLE_THEMES.podium);
        const num = Number(stageId);
        const base = CANDLE_THEMES[num];
        if (!base) return null;
        const branding = getEventBranding();
        const cloned = deepClone(base);
        cloned.badge = cloned.badge.replace(/^שלב\s+\d+/, `${branding.stageUnitName} ${num}`);
        return cloned;
    }

    function computeQuestionTimings(questionObj, settingsOverride) {
        const s = settingsOverride || state.settings || DEFAULT_SETTINGS;
        const baseRead = Math.max(0, Math.min(15, Number(s.readDelaySec ?? 8)));
        const baseAnswer = Math.max(3, Math.min(60, Number(s.answerDurationSec ?? 10)));
        const smartOn = s.smartTimersEnabled !== false;

        if (!questionObj || !smartOn) {
            return {
                readSec: baseRead,
                answerSec: baseAnswer,
                addedReadSec: 0,
                addedAnswerSec: 0,
                isLongQuestion: false,
                extraTimeLabel: '',
                questionWords: 0,
                optionsWords: 0,
                totalWords: 0
            };
        }

        const qWords = countWords(questionObj.title) + countWords(questionObj.question);
        const optionsArr = Array.isArray(questionObj.options) ? questionObj.options : [];
        const optionsWords = countWords(optionsArr.join(' '));
        const totalWords = qWords + optionsWords;

        let readSec = baseRead;
        if (baseRead > 0) {
            if (totalWords <= 22) {
                readSec = Math.max(6, Math.min(baseRead, 7));
            } else if (totalWords <= 40) {
                const add = Math.min(4, Math.ceil((totalWords - 22) / 5));
                readSec = Math.min(14, baseRead + add);
            } else {
                const add = Math.min(12, 4 + Math.ceil((totalWords - 40) / 4.5));
                readSec = Math.min(20, baseRead + add);
            }
        }

        let answerSec = baseAnswer;
        if (optionsWords > 12 && optionsWords <= 28) {
            const addAns = Math.min(4, Math.ceil((optionsWords - 12) / 4));
            answerSec = Math.min(20, baseAnswer + addAns);
        } else if (optionsWords > 28) {
            const addAns = Math.min(8, 4 + Math.ceil((optionsWords - 28) / 4));
            answerSec = Math.min(22, baseAnswer + addAns);
        }

        const addedReadSec = Math.max(0, readSec - baseRead);
        const addedAnswerSec = Math.max(0, answerSec - baseAnswer);
        const isLongQuestion = addedReadSec >= 2 || addedAnswerSec >= 2;

        let extraTimeLabel = '';
        if (addedReadSec > 0 && addedAnswerSec > 0) {
            extraTimeLabel = `📖 טקסט ארוך • +${addedReadSec} שנ׳ קריאה ו-+${addedAnswerSec} שנ׳ מענה`;
        } else if (addedReadSec > 0) {
            extraTimeLabel = `📖 שאלה ארוכה • +${addedReadSec} שנ׳ קריאה`;
        } else if (addedAnswerSec > 0) {
            extraTimeLabel = `📖 תשובות ארוכות • +${addedAnswerSec} שנ׳ מענה`;
        }

        return {
            readSec,
            answerSec,
            addedReadSec,
            addedAnswerSec,
            isLongQuestion,
            extraTimeLabel,
            questionWords: qWords,
            optionsWords,
            totalWords
        };
    }

    function normalizePhone(raw) {
        if (!raw) return '';
        let digits = String(raw).replace(/\D/g, '');
        if (digits.startsWith('972')) {
            digits = '0' + digits.slice(3);
        }
        return digits;
    }

    function clampSettings(rawSettings) {
        const merged = Object.assign({}, deepClone(DEFAULT_SETTINGS), rawSettings || {});
        merged.readDelaySec = Math.max(0, Math.min(15, Number(merged.readDelaySec ?? 8)));
        merged.answerDurationSec = Math.max(3, Math.min(60, Number(merged.answerDurationSec ?? 10)));
        merged.revealDurationSec = Math.max(2, Math.min(30, Number(merged.revealDurationSec ?? 4)));
        if (!ANIM_SPEED_MAP[merged.animSpeed]) {
            merged.animSpeed = 'normal';
        }
        merged.phoneNumber = String(merged.phoneNumber || '077-532-9536').trim() || '077-532-9536';
        merged.phoneExt = String(merged.phoneExt || '7').trim() || '7';
        merged.familyPin = String(merged.familyPin || (IS_DEMO_ROOM ? '1234' : ACTIVE_ROOM_CODE)).trim() || '2026';
        merged.theme = 'bright';
        merged.bgmVolume = Math.max(0.05, Math.min(1, Number(merged.bgmVolume ?? 0.35)));
        merged.hostVolume = Math.max(0.1, Math.min(1, Number(merged.hostVolume ?? 1.0)));
        merged.meetFallbackUrl = String(merged.meetFallbackUrl || '').trim();
        merged.autoFlow = merged.autoFlow !== false;
        merged.autoAdvanceStages = merged.autoAdvanceStages !== false;
        merged.stageSummaryAutoSec = Math.max(0, Math.min(30, Number(merged.stageSummaryAutoSec ?? 10)));
        merged.autopilotPreset = AUTOPILOT_PRESETS[merged.autopilotPreset] ? merged.autopilotPreset : 'energetic';
        merged.participantMode = merged.participantMode === 'individuals' ? 'individuals' : 'teams';
        merged.giantWinnerEnabled = merged.giantWinnerEnabled !== false;
        merged.hostVoiceEnabled = merged.hostVoiceEnabled !== false;
        merged.autoBuzzer = merged.autoBuzzer !== false;
        merged.smartTimersEnabled = merged.smartTimersEnabled !== false;
        merged.houseVoicesEnabled = merged.houseVoicesEnabled !== false;
        merged.aiRoastsEnabled = merged.aiRoastsEnabled !== false;
        merged.stageBumperEnabled = merged.stageBumperEnabled !== false;
        merged.cleanTvMode = merged.cleanTvMode !== false;

        if (!EVENT_PRESETS[merged.eventPreset]) {
            merged.eventPreset = IS_PRIVATE_HOME_ROOM ? 'hanukkah' : 'universal';
        }
        const activePreset = EVENT_PRESETS[merged.eventPreset];
        merged.eventTitle = String(merged.eventTitle || activePreset.titleDefault).trim().slice(0, 60) || activePreset.titleDefault;
        merged.eventSubtitle = String(merged.eventSubtitle || activePreset.subtitleDefault).trim().slice(0, 60) || activePreset.subtitleDefault;
        merged.honoreeName = String(merged.honoreeName || activePreset.honoreeDefault).trim().slice(0, 40) || activePreset.honoreeDefault;
        merged.stageUnitName = String(merged.stageUnitName || activePreset.stageUnitName).trim().slice(0, 16) || activePreset.stageUnitName;
        merged.stageUnitPlural = String(merged.stageUnitPlural || activePreset.stageUnitPlural).trim().slice(0, 16) || activePreset.stageUnitPlural;
        merged.customLogoDataUrl = typeof merged.customLogoDataUrl === 'string' && merged.customLogoDataUrl.length < 350000
            ? merged.customLogoDataUrl.trim()
            : '';
        merged.commercialMode = !IS_PRIVATE_HOME_ROOM ? true : Boolean(merged.commercialMode);

        return merged;
    }

    function mergeNewDefaultItems(savedStages) {
        let addedAny = false;
        const baseStages = IS_PRIVATE_HOME_ROOM ? DEFAULT_STAGES : DEFAULT_COMMERCIAL_STAGES;
        const mergedStages = savedStages.map((savedStage) => {
            const defStage = baseStages.find((d) => Number(d.id) === Number(savedStage.id));
            if (!defStage || !Array.isArray(defStage.items)) {
                return savedStage;
            }
            if (!Array.isArray(savedStage.items)) {
                savedStage.items = [];
            }
            const existingIds = new Set(savedStage.items.map((it) => it && it.id).filter(Boolean));
            defStage.items.forEach((defItem) => {
                if (defItem && defItem.id && !existingIds.has(defItem.id)) {
                    savedStage.items.push(deepClone(defItem));
                    existingIds.add(defItem.id);
                    addedAny = true;
                }
            });
            return savedStage;
        });
        return { mergedStages, addedAny };
    }

    function normalizeHouseObject(rawHouse, fallbackIndex) {
        const id = Number(rawHouse && rawHouse.id) || (fallbackIndex + 1);
        const defList = IS_PRIVATE_HOME_ROOM ? DEFAULT_HOUSES : DEFAULT_COMMERCIAL_TEAMS;
        const def = defList.find((d) => d.id === id) || null;
        const icon = (rawHouse && rawHouse.icon) || (def && def.icon) || TEAM_ICON_PALETTE[(id - 1) % TEAM_ICON_PALETTE.length];
        const color = (rawHouse && rawHouse.color) || (def && def.color) || TEAM_COLOR_PALETTE[(id - 1) % TEAM_COLOR_PALETTE.length];
        const name = String((rawHouse && rawHouse.name) || (def && def.name) || `שחקן ${id}`).trim();
        const shortName = String((rawHouse && rawHouse.shortName) || (def && def.shortName) || name.slice(0, 14)).trim();

        return {
            id,
            name,
            shortName,
            icon,
            color,
            desc: String((rawHouse && rawHouse.desc) || (def && def.desc) || '').trim(),
            score: Math.max(0, Number((rawHouse && rawHouse.score) || 0)),
            streak: Math.max(0, Number((rawHouse && rawHouse.streak) || 0)),
            phones: Array.isArray(rawHouse && rawHouse.phones) ? rawHouse.phones.slice() : []
        };
    }

    function init() {
        const savedSettings = IS_DEMO_ROOM ? null : safeGet(STORAGE_KEYS.SETTINGS);
        state.settings = clampSettings(savedSettings);

        const savedHouses = IS_DEMO_ROOM ? null : safeGet(STORAGE_KEYS.HOUSES);
        const savedPhones = IS_DEMO_ROOM ? {} : (safeGet(STORAGE_KEYS.PHONES) || {});
        const isIndiv = state.settings.participantMode === 'individuals';
        const maxAllowed = isIndiv ? MAX_INDIVIDUALS : MAX_HOUSES;

        if (Array.isArray(savedHouses) && (isIndiv || (savedHouses.length >= MIN_HOUSES && savedHouses.length <= maxAllowed))) {
            state.houses = savedHouses.slice(0, maxAllowed).map((h, i) => {
                const normalized = normalizeHouseObject(h, i);
                if (Array.isArray(savedPhones[normalized.id])) {
                    normalized.phones = savedPhones[normalized.id];
                }
                return normalized;
            });
        } else if (isIndiv) {
            state.houses = [];
        } else {
            const baseTeams = IS_PRIVATE_HOME_ROOM ? DEFAULT_HOUSES : DEFAULT_COMMERCIAL_TEAMS;
            state.houses = deepClone(baseTeams).map((h) => {
                if (Array.isArray(savedPhones[h.id])) {
                    h.phones = savedPhones[h.id];
                }
                return h;
            });
        }

        const defaultStagesSource = IS_PRIVATE_HOME_ROOM ? DEFAULT_STAGES : DEFAULT_COMMERCIAL_STAGES;
        const savedStages = IS_DEMO_ROOM ? null : safeGet(STORAGE_KEYS.STAGES);

        if (Array.isArray(savedStages) && savedStages.length === defaultStagesSource.length) {
            if (IS_PRIVATE_HOME_ROOM) {
                const { mergedStages, addedAny } = mergeNewDefaultItems(savedStages);
                state.stages = mergedStages;
                if (addedAny) saveStages();
            } else {
                state.stages = savedStages;
            }
        } else {
            state.stages = deepClone(defaultStagesSource);
        }

        const savedLit = IS_DEMO_ROOM ? [] : safeGet(STORAGE_KEYS.LIT_CANDLES);
        state.litCandles = Array.isArray(savedLit) ? savedLit : [];
    }

    function saveHouses() {
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.HOUSES, state.houses);
        }
    }

    function saveStages() {
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.STAGES, state.stages);
        }
    }

    function saveSettings(partial) {
        const next = partial && typeof partial === 'object'
            ? Object.assign({}, state.settings, partial)
            : state.settings;
        state.settings = clampSettings(next);
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.SETTINGS, state.settings);
        }
        return state.settings;
    }

    function resetSettings() {
        const keepUrl = state.settings.serverUrl || DEFAULT_SETTINGS.serverUrl;
        const keepPin = state.settings.familyPin || DEFAULT_SETTINGS.familyPin;
        const keepPhone = state.settings.phoneNumber || DEFAULT_SETTINGS.phoneNumber;
        const keepExt = state.settings.phoneExt || DEFAULT_SETTINGS.phoneExt;
        const keepTheme = state.settings.theme || DEFAULT_SETTINGS.theme;
        const keepMeet = state.settings.meetFallbackUrl || '';
        const keepPreset = state.settings.eventPreset || DEFAULT_SETTINGS.eventPreset;
        const keepTitle = state.settings.eventTitle || DEFAULT_SETTINGS.eventTitle;
        const keepSub = state.settings.eventSubtitle || DEFAULT_SETTINGS.eventSubtitle;
        const keepHonoree = state.settings.honoreeName || DEFAULT_SETTINGS.honoreeName;
        const keepLogo = state.settings.customLogoDataUrl || '';
        const keepMode = state.settings.participantMode || 'teams';

        state.settings = clampSettings(Object.assign({}, deepClone(DEFAULT_SETTINGS), {
            serverUrl: keepUrl,
            familyPin: keepPin,
            phoneNumber: keepPhone,
            phoneExt: keepExt,
            theme: keepTheme,
            meetFallbackUrl: keepMeet,
            eventPreset: keepPreset,
            eventTitle: keepTitle,
            eventSubtitle: keepSub,
            honoreeName: keepHonoree,
            customLogoDataUrl: keepLogo,
            participantMode: keepMode
        }));
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.SETTINGS, state.settings);
        }
        return state.settings;
    }

    function getAnimStepMs() {
        const key = (state.settings && state.settings.animSpeed) || 'normal';
        return ANIM_SPEED_MAP[key] || 600;
    }

    // =========================================================================
    // 7. ניהול מצב ההצצה המבוקר (DEMO / Preview-Only) ומצב קהל גדול (20–250)
    // =========================================================================
    function setRoomAccessState(info = {}) {
        if (!info || typeof info !== 'object') return state.roomMeta;
        if (info.roomCode) {
            state.roomMeta.roomCode = String(info.roomCode);
            state.roomMeta.isDemo = String(info.roomCode).toUpperCase() === DEMO_ROOM_CODE;
            state.roomMeta.isPrivateHome = String(info.roomCode) === DEFAULT_PRIVATE_ROOM;
        }
        if (typeof info.paid === 'boolean') state.roomMeta.paid = info.paid;
        if (typeof info.previewOnly === 'boolean') state.roomMeta.previewOnly = info.previewOnly;
        if (Number(info.maxPreviewQuestions) > 0) {
            state.roomMeta.maxPreviewQuestions = Number(info.maxPreviewQuestions);
        }
        if (info.participantMode === 'individuals' || info.participantMode === 'teams') {
            if (state.settings.participantMode !== info.participantMode) {
                setParticipantMode(info.participantMode, { preserveExisting: true });
            }
        }
        if (info.hostTitle && !IS_PRIVATE_HOME_ROOM && !safeGet(STORAGE_KEYS.SETTINGS)) {
            saveSettings({
                eventTitle: String(info.hostTitle).slice(0, 60),
                eventPreset: info.eventPreset || state.settings.eventPreset
            });
        }
        return state.roomMeta;
    }

    function isPreviewOnly() {
        return Boolean(state.roomMeta.isDemo || (state.roomMeta.previewOnly && !state.roomMeta.paid));
    }

    function getPreviewStatus() {
        const previewOnly = isPreviewOnly();
        const maxQ = Number(state.roomMeta.maxPreviewQuestions || MAX_PREVIEW_QUESTIONS);
        const played = Number(state.roomMeta.previewQuestionsPlayed || 0);
        return {
            roomCode: state.roomMeta.roomCode,
            isDemo: Boolean(state.roomMeta.isDemo),
            previewOnly,
            paid: Boolean(state.roomMeta.paid),
            maxPreviewQuestions: maxQ,
            played,
            remaining: Math.max(0, maxQ - played),
            reachedLimit: previewOnly && played >= maxQ
        };
    }

    function recordPreviewQuestionPlayed() {
        if (!isPreviewOnly()) return getPreviewStatus();
        state.roomMeta.previewQuestionsPlayed = Number(state.roomMeta.previewQuestionsPlayed || 0) + 1;
        return getPreviewStatus();
    }

    function resetPreviewCounter() {
        state.roomMeta.previewQuestionsPlayed = 0;
        return getPreviewStatus();
    }

    function isStageAllowedInPreview(stageId) {
        if (!isPreviewOnly()) return true;
        return Number(stageId) === 1;
    }

    function isIndividualsMode() {
        return Boolean(state.settings && state.settings.participantMode === 'individuals');
    }

    function setParticipantMode(mode, options = {}) {
        const nextMode = mode === 'individuals' ? 'individuals' : 'teams';
        const prevMode = state.settings.participantMode;
        saveSettings({ participantMode: nextMode });

        if (nextMode === 'teams' && state.houses.length < MIN_HOUSES) {
            const baseTeams = IS_PRIVATE_HOME_ROOM ? DEFAULT_HOUSES : DEFAULT_COMMERCIAL_TEAMS;
            state.houses = deepClone(baseTeams);
            persistPhoneMapFromHouses();
        } else if (nextMode === 'teams' && state.houses.length > MAX_HOUSES) {
            state.houses = state.houses.slice(0, MAX_HOUSES);
            persistPhoneMapFromHouses();
        } else if (nextMode === 'individuals' && prevMode === 'teams' && !options.preserveExisting) {
            // מעבר למצב יחידים נקי להצטרפות עצמית (שחקנים מצטרפים מ-/play ו-/register)
            state.houses = [];
            persistPhoneMapFromHouses();
        }

        return nextMode;
    }

    /**
     * מסנכרן שחקנים שהצטרפו עצמאית בשרת (מצב יחידים / קהל גדול עד 250 משתתפים)
     */
    function syncIndividualPlayersFromServer(serverHouses) {
        if (!Array.isArray(serverHouses)) return state.houses;
        const localById = new Map();
        state.houses.forEach((h) => localById.set(Number(h.id), h));

        const merged = serverHouses.slice(0, MAX_INDIVIDUALS).map((sh, idx) => {
            const id = Number(sh.id) || (idx + 1);
            const existing = localById.get(id);
            return {
                id,
                name: String(sh.name || (existing && existing.name) || `שחקן ${id}`).trim(),
                shortName: String(sh.shortName || sh.name || (existing && existing.shortName) || `שחקן ${id}`).trim().slice(0, 16),
                icon: sh.icon || (existing && existing.icon) || TEAM_ICON_PALETTE[(id - 1) % TEAM_ICON_PALETTE.length],
                color: sh.color || (existing && existing.color) || TEAM_COLOR_PALETTE[(id - 1) % TEAM_COLOR_PALETTE.length],
                desc: (existing && existing.desc) || '',
                score: Math.max(Number(existing ? existing.score : 0), Number(sh.score || 0)),
                streak: existing ? Number(existing.streak || 0) : 0,
                phones: Array.isArray(sh.phones) && sh.phones.length > 0
                    ? sh.phones.slice()
                    : (existing && Array.isArray(existing.phones) ? existing.phones.slice() : [])
            };
        });

        state.houses = merged;
        saveHouses();
        return state.houses;
    }

    function getScoreboardHouses(maxVisible = 10) {
        if (state.houses.length <= MAX_HOUSES) {
            return {
                isTopSlice: false,
                totalCount: state.houses.length,
                list: state.houses
            };
        }
        return {
            isTopSlice: true,
            totalCount: state.houses.length,
            list: getSortedHousesSnapshot().slice(0, maxVisible)
        };
    }

    // =========================================================================
    // 8. ניהול קבוצות/בתים גמיש (2 עד 20 בקבוצות, עד 250 ביחידים)
    // =========================================================================
    function getHouses() {
        return state.houses;
    }

    function getHouseById(id) {
        return state.houses.find((h) => Number(h.id) === Number(id)) || null;
    }

    function getNextAvailableHouseId() {
        const limit = isIndividualsMode() ? MAX_INDIVIDUALS : MAX_HOUSES;
        const used = new Set(state.houses.map((h) => Number(h.id)));
        for (let candidate = 1; candidate <= limit; candidate++) {
            if (!used.has(candidate)) return candidate;
        }
        return state.houses.length + 1;
    }

    function addHouse(partial = {}) {
        const limit = isIndividualsMode() ? MAX_INDIVIDUALS : MAX_HOUSES;
        if (state.houses.length >= limit) return null;
        const id = getNextAvailableHouseId();
        const def = IS_PRIVATE_HOME_ROOM ? DEFAULT_HOUSES.find((d) => d.id === id) : null;
        const defaultName = isIndividualsMode()
            ? `שחקן ${id}`
            : (state.settings.commercialMode || !def ? `קבוצה ${id}` : def.name);
        const name = String(partial.name || defaultName).trim().slice(0, 32) || defaultName;
        const shortName = String(partial.shortName || name.slice(0, 14)).trim().slice(0, 18) || name;
        const icon = String(partial.icon || (def && !state.settings.commercialMode ? def.icon : TEAM_ICON_PALETTE[(id - 1) % TEAM_ICON_PALETTE.length])).trim();
        const color = String(partial.color || TEAM_COLOR_PALETTE[(id - 1) % TEAM_COLOR_PALETTE.length]).trim();

        const newHouse = {
            id,
            name,
            shortName,
            icon,
            color,
            desc: String(partial.desc || '').trim(),
            score: 0,
            streak: 0,
            phones: []
        };

        state.houses.push(newHouse);
        persistPhoneMapFromHouses();
        return newHouse;
    }

    function updateHouse(houseId, partial = {}) {
        const house = getHouseById(houseId);
        if (!house) return null;
        if (typeof partial.name === 'string' && partial.name.trim()) {
            house.name = partial.name.trim().slice(0, 32);
        }
        if (typeof partial.shortName === 'string' && partial.shortName.trim()) {
            house.shortName = partial.shortName.trim().slice(0, 18);
        } else if (typeof partial.name === 'string' && partial.name.trim() && !partial.keepShortName) {
            house.shortName = house.name.slice(0, 15);
        }
        if (typeof partial.icon === 'string' && partial.icon.trim()) {
            house.icon = partial.icon.trim().slice(0, 6);
        }
        if (typeof partial.color === 'string' && partial.color.trim()) {
            house.color = partial.color.trim();
        }
        if (typeof partial.desc === 'string') {
            house.desc = partial.desc.trim().slice(0, 60);
        }
        saveHouses();
        return house;
    }

    function removeHouse(houseId) {
        if (!isIndividualsMode() && state.houses.length <= MIN_HOUSES) return false;
        const targetId = Number(houseId);
        const before = state.houses.length;
        state.houses = state.houses.filter((h) => Number(h.id) !== targetId);
        if (state.houses.length === before) return false;
        persistPhoneMapFromHouses();
        return true;
    }

    function setHouseCount(targetCount) {
        const desired = Math.max(MIN_HOUSES, Math.min(MAX_HOUSES, Number(targetCount) || 8));
        while (state.houses.length < desired) {
            if (!addHouse()) break;
        }
        if (state.houses.length > desired) {
            state.houses = state.houses.slice(0, desired);
            persistPhoneMapFromHouses();
        }
        return state.houses;
    }

    function resetHousesToDefault() {
        const base = IS_PRIVATE_HOME_ROOM ? DEFAULT_HOUSES : DEFAULT_COMMERCIAL_TEAMS;
        state.houses = deepClone(base);
        persistPhoneMapFromHouses();
        return state.houses;
    }

    function updateHouseScore(id, delta) {
        const house = getHouseById(id);
        if (!house) return null;
        house.score = Math.max(0, (Number(house.score) || 0) + Number(delta || 0));
        saveHouses();
        return house;
    }

    function setHouseScoreExact(id, score) {
        const house = getHouseById(id);
        if (!house) return null;
        house.score = Math.max(0, Number(score) || 0);
        saveHouses();
        return house;
    }

    function setHouseStreak(id, streak) {
        const house = getHouseById(id);
        if (!house) return null;
        house.streak = Math.max(0, Number(streak) || 0);
        saveHouses();
        return house;
    }

    function persistPhoneMapFromHouses() {
        const cleanMap = {};
        state.houses.forEach((h) => {
            if (!Array.isArray(h.phones)) h.phones = [];
            cleanMap[h.id] = h.phones.slice();
        });
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.PHONES, cleanMap);
        }
        saveHouses();
        return cleanMap;
    }

    function getPhoneMappings() {
        const map = {};
        state.houses.forEach((h) => {
            map[h.id] = Array.isArray(h.phones) ? h.phones.slice() : [];
        });
        return map;
    }

    function savePhoneMappings(map) {
        const seenGlobal = new Set();
        state.houses.forEach((h) => {
            const rawList = map && map[h.id];
            let arr = [];
            if (Array.isArray(rawList)) {
                arr = rawList;
            } else if (typeof rawList === 'string') {
                arr = rawList.split(/[,;\r\n]+/);
            }
            const uniqueForHouse = [];
            arr.forEach((item) => {
                const clean = normalizePhone(item);
                if (clean.length >= 7 && !seenGlobal.has(clean)) {
                    seenGlobal.add(clean);
                    uniqueForHouse.push(clean);
                }
            });
            h.phones = uniqueForHouse;
        });
        return persistPhoneMapFromHouses();
    }

    function addPhoneToHouse(houseId, rawPhone) {
        const clean = normalizePhone(rawPhone);
        const targetId = Number(houseId);
        if (!clean || clean.length < 7 || !targetId) return false;

        state.houses.forEach((h) => {
            if (!Array.isArray(h.phones)) h.phones = [];
            h.phones = h.phones.filter((p) => normalizePhone(p) !== clean);
        });

        const house = getHouseById(targetId);
        if (!house) return false;
        house.phones.push(clean);

        persistPhoneMapFromHouses();
        return true;
    }

    function removePhoneFromHouse(houseId, rawPhone) {
        const clean = normalizePhone(rawPhone);
        const targetId = Number(houseId);
        if (!clean || !targetId) return false;

        const house = getHouseById(targetId);
        if (!house || !Array.isArray(house.phones)) return false;

        const beforeLen = house.phones.length;
        house.phones = house.phones.filter((p) => normalizePhone(p) !== clean);
        if (house.phones.length === beforeLen) return false;

        persistPhoneMapFromHouses();
        return true;
    }

    function findHouseByPhone(rawPhone) {
        const target = normalizePhone(rawPhone);
        if (!target) return null;
        return state.houses.find((h) =>
            Array.isArray(h.phones) && h.phones.some((p) => normalizePhone(p) === target)
        ) || null;
    }

    function getStages() {
        return state.stages;
    }

    function getStage(stageId) {
        return state.stages.find((s) => Number(s.id) === Number(stageId)) || null;
    }

    function resetStage(stageId) {
        const baseStages = IS_PRIVATE_HOME_ROOM ? DEFAULT_STAGES : DEFAULT_COMMERCIAL_STAGES;
        const idx = state.stages.findIndex((s) => Number(s.id) === Number(stageId));
        const def = baseStages.find((s) => Number(s.id) === Number(stageId));
        if (idx !== -1 && def) {
            state.stages[idx] = deepClone(def);
            saveStages();
            return state.stages[idx];
        }
        return null;
    }

    function resetAllStages() {
        const baseStages = IS_PRIVATE_HOME_ROOM ? DEFAULT_STAGES : DEFAULT_COMMERCIAL_STAGES;
        state.stages = deepClone(baseStages);
        if (!IS_DEMO_ROOM) {
            safeRemove(STORAGE_KEYS.STAGES);
        }
        saveStages();
        return state.stages;
    }

    /**
     * הטמעת משחק שלם של כל 8 השלבים שנוצר בצ׳אט מפיק ה-AI (v7.0)
     * mode: 'replace' (מחליף את תוכן כל 8 השלבים) | 'append' (מוסיף לשאלות הקיימות)
     */
    function applyFull8StageGame(stagesPayload, mode = 'replace') {
        if (!stagesPayload || typeof stagesPayload !== 'object') return false;
        const isReplace = mode !== 'append';

        for (let stageNum = 1; stageNum <= 7; stageNum++) {
            const incoming = stagesPayload[`stage${stageNum}`];
            const target = getStage(stageNum);
            if (!incoming || !target) continue;

            if (typeof incoming.title === 'string' && incoming.title.trim()) {
                target.title = incoming.title.trim().slice(0, 50);
            }
            if (Array.isArray(incoming.items) && incoming.items.length > 0) {
                const cloned = deepClone(incoming.items);
                target.items = isReplace
                    ? cloned
                    : (Array.isArray(target.items) ? target.items.concat(cloned) : cloned);
            }
        }

        const incoming8 = stagesPayload.stage8;
        const target8 = getStage(8);
        if (incoming8 && target8) {
            if (typeof incoming8.title === 'string' && incoming8.title.trim()) {
                target8.title = incoming8.title.trim().slice(0, 50);
            }
            if (Number(incoming8.bonusPoints) > 0) {
                target8.bonusPoints = Math.max(5, Math.min(50, Number(incoming8.bonusPoints)));
            }
            if (Array.isArray(incoming8.choices) && incoming8.choices.length >= 2) {
                target8.choices = deepClone(incoming8.choices.slice(0, 2));
            }
        }

        saveStages();
        return true;
    }

    /**
     * ייצוא כל 8 השלבים והמיתוג לשמירה בענן (Redis / Snapshot)
     */
    function exportCloudContentPayload() {
        const b = getEventBranding();
        return {
            stages: deepClone(state.stages),
            branding: {
                eventPreset: b.eventPreset,
                eventTitle: b.eventTitle,
                eventSubtitle: b.eventSubtitle,
                honoreeName: b.honoreeName,
                stageUnitName: b.stageUnitName,
                stageUnitPlural: b.stageUnitPlural,
                commercialMode: Boolean(b.commercialMode),
                customLogoDataUrl: b.customLogoDataUrl || ''
            }
        };
    }

    /**
     * הטמעת תוכן 8 השלבים והמיתוג שנטענו מהענן (זמין מכל מחשב!)
     */
    function applyCloudContentPayload(content) {
        if (!content || typeof content !== 'object' || IS_DEMO_ROOM) return false;
        let changed = false;

        if (Array.isArray(content.stages) && content.stages.length > 0) {
            state.stages = deepClone(content.stages);
            saveStages();
            changed = true;
        }

        if (content.branding && typeof content.branding === 'object') {
            const b = content.branding;
            const patch = {};
            if (b.eventPreset && EVENT_PRESETS[b.eventPreset]) patch.eventPreset = b.eventPreset;
            if (typeof b.eventTitle === 'string' && b.eventTitle.trim()) patch.eventTitle = b.eventTitle.trim().slice(0, 60);
            if (typeof b.eventSubtitle === 'string') patch.eventSubtitle = b.eventSubtitle.trim().slice(0, 60);
            if (typeof b.honoreeName === 'string' && b.honoreeName.trim()) patch.honoreeName = b.honoreeName.trim().slice(0, 40);
            if (typeof b.stageUnitName === 'string' && b.stageUnitName.trim()) patch.stageUnitName = b.stageUnitName.trim().slice(0, 16);
            if (typeof b.stageUnitPlural === 'string' && b.stageUnitPlural.trim()) patch.stageUnitPlural = b.stageUnitPlural.trim().slice(0, 16);
            if (typeof b.customLogoDataUrl === 'string') patch.customLogoDataUrl = b.customLogoDataUrl.trim();
            if (typeof b.commercialMode === 'boolean') patch.commercialMode = IS_PRIVATE_HOME_ROOM ? b.commercialMode : true;
            if (Object.keys(patch).length > 0) {
                saveSettings(patch);
                changed = true;
            }
        }

        return changed;
    }

    function getLitCandles() {
        return state.litCandles;
    }

    function isCandleLit(stageId) {
        return state.litCandles.includes(Number(stageId));
    }

    function lightCandle(stageId) {
        const num = Number(stageId);
        if (!state.litCandles.includes(num)) {
            state.litCandles.push(num);
            if (!IS_DEMO_ROOM) {
                safeSet(STORAGE_KEYS.LIT_CANDLES, state.litCandles);
            }
        }
    }

    function resetScoresAndProgress() {
        state.houses.forEach((h) => {
            h.score = 0;
            h.streak = 0;
        });
        state.litCandles = [];
        state.stageSnapshots = {};
        state.stageFastest = {};
        state.roomMeta.previewQuestionsPlayed = 0;
        resetRoastHistory();
        saveHouses();
        if (!IS_DEMO_ROOM) {
            safeSet(STORAGE_KEYS.LIT_CANDLES, []);
        }
    }

    // =========================================================================
    // 9. מנוע בחירת עקיצות AI הומוריסטיות בצחוק
    // =========================================================================
    function resetRoastHistory() {
        state.roastTracker = {
            questionCounter: 0,
            lastRoastQuestion: -10,
            missStreakByHouse: {},
            lastRoastedAtByHouse: {}
        };
    }

    function getHouseRoastInfo(houseId) {
        const id = Number(houseId);
        const house = getHouseById(id);
        if (!house) return null;
        const isCommercial = Boolean(state.settings && state.settings.commercialMode);
        const customText = (!isCommercial && IS_PRIVATE_HOME_ROOM && HOUSE_ROAST_TEXTS[house.id])
            ? HOUSE_ROAST_TEXTS[house.id]
            : `${house.shortName}, לא להירדם על הקליקר — מחכים לקאמבק שלכם לצמרת! 😂🔥`;
        return {
            houseId: house.id,
            houseName: house.name,
            houseShortName: house.shortName,
            houseIcon: house.icon,
            text: customText
        };
    }

    function recordQuestionOutcomes(summary) {
        if (!summary || summary.isPoll) return;
        const rt = state.roastTracker;
        rt.questionCounter += 1;

        const winnerIds = new Set((summary.winners || []).map((w) => Number(w.houseId)));
        const wrongIds = new Set((summary.wrongVoters || []).map((v) => Number(v.houseId)));

        state.houses.forEach((h) => {
            const id = Number(h.id);
            if (winnerIds.has(id)) {
                rt.missStreakByHouse[id] = 0;
            } else if (wrongIds.has(id)) {
                rt.missStreakByHouse[id] = (rt.missStreakByHouse[id] || 0) + 1;
            } else if (summary.totalVotes >= 2 && state.houses.length <= MAX_HOUSES) {
                rt.missStreakByHouse[id] = (rt.missStreakByHouse[id] || 0) + 1;
            }
        });
    }

    function pickRoastCandidate(summary) {
        if (!summary || summary.isPoll) return null;
        if (state.settings && state.settings.aiRoastsEnabled === false) return null;
        if (state.houses.length > MAX_HOUSES) return null;

        const rt = state.roastTracker;
        const sinceLast = rt.questionCounter - rt.lastRoastQuestion;
        if (rt.questionCounter < 2 || sinceLast < 3) return null;

        const winnerIds = new Set((summary.winners || []).map((w) => Number(w.houseId)));
        const wrongIds = new Set((summary.wrongVoters || []).map((v) => Number(v.houseId)));

        const eligible = (houseId) => {
            if (winnerIds.has(houseId)) return false;
            const lastForHouse = rt.lastRoastedAtByHouse[houseId];
            if (typeof lastForHouse === 'number' && rt.questionCounter - lastForHouse < 6) {
                return false;
            }
            return true;
        };

        const activeWrongStreak = state.houses
            .filter((h) => wrongIds.has(h.id) && eligible(h.id) && (rt.missStreakByHouse[h.id] || 0) >= 2)
            .sort((a, b) => (rt.missStreakByHouse[b.id] || 0) - (rt.missStreakByHouse[a.id] || 0));

        if (activeWrongStreak.length > 0) {
            return getHouseRoastInfo(activeWrongStreak[0].id);
        }

        const activeWrong = state.houses.filter((h) => wrongIds.has(h.id) && eligible(h.id));
        if (activeWrong.length > 0) {
            const pick = activeWrong[Math.floor(Math.random() * activeWrong.length)];
            return getHouseRoastInfo(pick.id);
        }

        if (summary.totalVotes >= 2 && sinceLast >= 4) {
            const sortedAsc = state.houses
                .slice()
                .sort((a, b) => (Number(a.score) || 0) - (Number(b.score) || 0) || b.id - a.id);
            const stuckBottom = sortedAsc.find((h) => eligible(h.id) && (rt.missStreakByHouse[h.id] || 0) >= 2);
            if (stuckBottom) {
                return getHouseRoastInfo(stuckBottom.id);
            }
        }

        return null;
    }

    function pickRandomRoastHouse() {
        if (state.houses.length === 0) return null;
        const rt = state.roastTracker;
        const candidates = state.houses.filter((h) => {
            const last = rt.lastRoastedAtByHouse[h.id];
            return typeof last !== 'number' || rt.questionCounter - last >= 3;
        });
        const pool = candidates.length > 0 ? candidates : state.houses;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        return pick ? getHouseRoastInfo(pick.id) : null;
    }

    function markHouseRoasted(houseId) {
        const id = Number(houseId);
        if (!id) return;
        const rt = state.roastTracker;
        rt.lastRoastQuestion = rt.questionCounter;
        rt.lastRoastedAtByHouse[id] = rt.questionCounter;
    }

    // =========================================================================
    // 10. שלישיית הצמרת, מצעד המהפכים ושיאן המהירות של השלב
    // =========================================================================
    function getSortedHousesSnapshot() {
        return state.houses
            .slice()
            .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0) || a.id - b.id);
    }

    function getTop3Houses() {
        return getSortedHousesSnapshot().slice(0, 3);
    }

    function snapshotStageStart(stageId) {
        const key = String(stageId);
        const sorted = getSortedHousesSnapshot();
        const ranks = {};
        sorted.forEach((h, idx) => {
            ranks[h.id] = {
                rank: idx + 1,
                score: Number(h.score) || 0
            };
        });

        state.stageSnapshots[key] = {
            leaderId: sorted[0] && sorted[0].score > 0 ? sorted[0].id : null,
            leaderScore: sorted[0] ? Number(sorted[0].score) || 0 : 0,
            ranks
        };
        state.stageFastest[key] = null;
    }

    function getStageFastest(stageId) {
        const key = String(stageId);
        const rec = state.stageFastest[key];
        return rec ? deepClone(rec) : null;
    }

    function setStageFastest(stageId, record) {
        const key = String(stageId);
        state.stageFastest[key] = record ? deepClone(record) : null;
    }

    function recordFastestAnswer(stageId, winnerObj) {
        if (!stageId || !winnerObj || !winnerObj.elapsedMs) return;
        const key = String(stageId);
        const current = state.stageFastest[key];
        if (!current || Number(winnerObj.elapsedMs) < Number(current.elapsedMs)) {
            state.stageFastest[key] = {
                houseId: winnerObj.houseId,
                houseName: winnerObj.houseName,
                houseShortName: winnerObj.houseShortName,
                houseIcon: winnerObj.houseIcon,
                elapsedMs: Number(winnerObj.elapsedMs),
                elapsedSec: winnerObj.elapsedSec || (Number(winnerObj.elapsedMs) / 1000).toFixed(2)
            };
        }
    }

    function getStageAnalytics(stageId) {
        const key = String(stageId);
        const snap = state.stageSnapshots[key] || null;
        const sortedNow = getSortedHousesSnapshot();
        const rankChanges = {};

        sortedNow.forEach((h, idx) => {
            const newRank = idx + 1;
            const prev = snap && snap.ranks && snap.ranks[h.id] ? snap.ranks[h.id] : null;
            const prevRank = prev ? prev.rank : newRank;
            const prevScore = prev ? prev.score : 0;
            rankChanges[h.id] = {
                prevRank,
                newRank,
                deltaRank: prevRank - newRank,
                scoreGained: Math.max(0, (Number(h.score) || 0) - prevScore)
            };
        });

        const newLeader = sortedNow[0] && sortedNow[0].score > 0 ? sortedNow[0] : null;
        const leaderChanged = Boolean(
            snap &&
            snap.leaderId &&
            newLeader &&
            Number(snap.leaderId) !== Number(newLeader.id)
        );

        return {
            sortedNow,
            rankChanges,
            leaderChanged,
            newLeader,
            fastestRecord: state.stageFastest[key] || null
        };
    }

    init();

    window.GameData = {
        MIN_HOUSES,
        MAX_HOUSES,
        MAX_INDIVIDUALS,
        MAX_PREVIEW_QUESTIONS,
        ACTIVE_ROOM_CODE,
        IS_PRIVATE_HOME_ROOM,
        IS_DEMO_ROOM,
        AI_TONE_STYLES: deepClone(AI_TONE_STYLES),
        TEAM_ICON_PALETTE: deepClone(TEAM_ICON_PALETTE),
        TEAM_COLOR_PALETTE: deepClone(TEAM_COLOR_PALETTE),
        AUTOPILOT_PRESETS: deepClone(AUTOPILOT_PRESETS),
        EVENT_PRESETS: deepClone(EVENT_PRESETS),
        DEFAULT_SETTINGS: deepClone(DEFAULT_SETTINGS),
        DEFAULT_HOUSES: deepClone(DEFAULT_HOUSES),
        DEFAULT_COMMERCIAL_TEAMS: deepClone(DEFAULT_COMMERCIAL_TEAMS),
        DEFAULT_STAGES: deepClone(DEFAULT_STAGES),
        DEFAULT_COMMERCIAL_STAGES: deepClone(DEFAULT_COMMERCIAL_STAGES),
        WHEEL_GROUPS: deepClone(WHEEL_GROUPS),
        MEMBER_TO_HOUSE_ID: deepClone(MEMBER_TO_HOUSE_ID),
        CANDLE_THEMES: deepClone(CANDLE_THEMES),
        HOUSE_ROAST_TEXTS: deepClone(HOUSE_ROAST_TEXTS),

        init,
        deepClone,
        normalizePhone,
        getAvailableWheelGroups,
        resolveHouseIdByMemberName,
        getEventPresets,
        getAutopilotPresets,
        applyAutopilotPreset,
        getActiveEventPreset,
        getEventBranding,
        applyEventPreset,
        getStageTheme,
        computeQuestionTimings,

        setRoomAccessState,
        isPreviewOnly,
        getPreviewStatus,
        recordPreviewQuestionPlayed,
        resetPreviewCounter,
        isStageAllowedInPreview,

        isIndividualsMode,
        setParticipantMode,
        syncIndividualPlayersFromServer,
        getScoreboardHouses,

        getSettings: () => state.settings,
        saveSettings,
        resetSettings,
        getAnimStepMs,

        getHouses,
        getHouseById,
        addHouse,
        updateHouse,
        removeHouse,
        setHouseCount,
        resetHousesToDefault,
        updateHouseScore,
        setHouseScoreExact,
        setHouseStreak,
        saveHouses,

        getPhoneMappings,
        savePhoneMappings,
        addPhoneToHouse,
        removePhoneFromHouse,
        findHouseByPhone,

        getStages,
        getStage,
        saveStages,
        resetStage,
        resetAllStages,
        applyFull8StageGame,
        exportCloudContentPayload,
        applyCloudContentPayload,

        getLitCandles,
        isCandleLit,
        lightCandle,
        resetScoresAndProgress,

        getHouseRoastInfo,
        recordQuestionOutcomes,
        pickRoastCandidate,
        pickRandomRoastHouse,
        markHouseRoasted,
        resetRoastHistory,

        getSortedHousesSnapshot,
        getTop3Houses,
        snapshotStageStart,
        getStageFastest,
        setStageFastest,
        recordFastestAnswer,
        getStageAnalytics
    };
})();