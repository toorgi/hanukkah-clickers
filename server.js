/**
 * ============================================================================
 * שרת הקליקרים, הלובי החי, הווידאו הדו-כיווני והאולפן – "אור האירוע" (v6.0 Pro)
 * קובץ: server.js (גרסה מלאה, נקייה ומאוזנת – 0 תלויות npm חדשות)
 *
 * שדרוגי v6.0 Pro (חוויית לקוח אפס-חיכוך):
 * 1. מנוע Workspace Bootstrap אוטומטי: התחברות ב-Google או OTP יוצרת אוטומטית
 *    מרחב משחק אישי ללקוח מאחורי הקלעים ומכניסה אותו ישר לאולפן (בלי "פתיחת חדר"!)
 * 2. API נקי לפאנל האזור האישי בתוך האולפן:
 *    - GET/POST /api/workspace/bootstrap (טעינה אוטומטית של האירוע הפעיל + האירועים שלי)
 *    - POST /api/workspace/new-event (פתיחת אירוע נוסף בשם אחד בלבד)
 *    - POST /api/workspace/event/:roomCode/update (שינוי שם/סוג/מצב משתתפים בקליק)
 * 3. ממשק לקוח אחד מאוחד: /app ו-/studio פותחים את האולפן המאוחד, ו-/portal מפנה
 *    אוטומטית לתוך האולפן עם פאנל האזור האישי פתוח (ולמנהל נשמרת גישה קלאסית ב-/portal?classic=1)
 * 4. שימור 100% של כל המנוע הקיים: חדר 2026, DEMO, ימות המשיח, קהל עד 250,
 *    WebRTC, שדרן AI היברידי, אשף AI, Resend Email, וגיבוי ענן Upstash Redis
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const url = require('url');
const crypto = require('crypto');
const express = require('express');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// מגן Rate-Limiting קל ל-API (לא מגביל את /yemot או /health)
const apiRateBuckets = new Map();
function apiRateLimiter(req, res, next) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',')[0].trim();
    const now = Date.now();
    let bucket = apiRateBuckets.get(ip);
    if (!bucket || now - bucket.windowStart > 60000) {
        bucket = { windowStart: now, count: 1 };
        apiRateBuckets.set(ip, bucket);
        return next();
    }
    bucket.count += 1;
    if (bucket.count > 120) {
        return res.status(429).json({ ok: false, error: 'Too many requests – please slow down' });
    }
    return next();
}
app.use('/api', apiRateLimiter);

const PUBLIC_DIR = path.join(__dirname, 'public');
const AUDIO_BGM_DIR = path.join(PUBLIC_DIR, 'audio', 'bgm');
const AUDIO_HOST_DIR = path.join(PUBLIC_DIR, 'audio', 'host');
const AUDIO_HOUSES_DIR = path.join(PUBLIC_DIR, 'audio', 'houses');

// הגשת קבצים סטטיים מתיקיית public/ (index: false כדי ש-GET / ינותב חכם לדף הנחיתה או לאולפן)
app.use(express.static(PUBLIC_DIR, { index: false }));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ============================================================================
// 1. קבועים, הגדרות ענן וברירת מחדל של קבוצות
// ============================================================================
const DEFAULT_ROOM_CODE = String(process.env.DEFAULT_ROOM_CODE || '2026').trim();
const YEMOT_MULTI_ROOM_ENV = String(process.env.YEMOT_MULTI_ROOM || '0') === '1';
const YEMOT_ROOM_PROMPT = String(
    process.env.YEMOT_ROOM_PROMPT || 't-נא להקיש קוד משחק בן ארבע ספרות'
).trim();
const YEMOT_INVALID_ROOM_PROMPT = String(
    process.env.YEMOT_INVALID_ROOM_PROMPT || 't-קוד המשחק לא נמצא, נא לנסות שוב'
).trim();

const PHONE_ROOM_MEMORY_TTL_MS = 12 * 60 * 60 * 1000; // 12 שעות זיכרון לשיחה שהתנתקה
const IDLE_ROOM_TTL_MS = 24 * 60 * 60 * 1000;         // ניקוי חדרים זמניים ללא בעלים אחרי 24 שעות חוסר פעילות
const DEMO_ROOM_CODE = 'DEMO';
const MAX_PLAYERS = 250;                              // תמיכה בקהל גדול עד 250 משתתפים במקביל!
const MAX_PREVIEW_QUESTIONS = 3;                      // הגבלת הצצה ל-3 שאלות ב-DEMO ובטיוטה טרם תשלום

// הגדרות התחברות Google, הרשאות מנהל ושליחת מיילים אוטומטית (0 תלויות npm)
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const SUPPORT_EMAIL = String(process.env.SUPPORT_EMAIL || 'or.haerua.app@gmail.com').trim();
const ADMIN_EMAILS = String(process.env.ADMIN_EMAIL || SUPPORT_EMAIL)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
const AUTH_SECRET = String(
    process.env.AUTH_SECRET || process.env.BILLING_WEBHOOK_SECRET || 'or_haerua_v6_hmac_secret_2026'
).trim();
const RESEND_API_KEY = String(process.env.RESEND_API_KEY || '').trim();
const MAIL_FROM = String(process.env.MAIL_FROM || 'אור האירוע <onboarding@resend.dev>').trim();

// הגדרות גיבוי ענן Upstash Redis REST + Fallback מקומי (0 תלויות npm)
const UPSTASH_REDIS_REST_URL = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const UPSTASH_REDIS_REST_TOKEN = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const REDIS_SNAPSHOT_KEY = String(process.env.REDIS_SNAPSHOT_KEY || 'hanukkah_saas_rooms_snapshot_v50').trim();
const LOCAL_SNAPSHOT_PATH = path.join(__dirname, '.rooms_snapshot.json');

// הגדרות סליקה ישראלית (Grow / CardCom / Bit)
const BILLING_WEBHOOK_SECRET = String(process.env.BILLING_WEBHOOK_SECRET || '').trim();
const PLAN_CATALOG = {
    web_249: { id: 'web_249', name: 'חבילת סמארטפון וחו״ל (Web)', priceNis: 249, yemotEnabled: false, aiHostEnabled: false },
    studio_499: { id: 'studio_499', name: 'חבילת אולפן פרימיום (כשר + AI)', priceNis: 499, yemotEnabled: true, aiHostEnabled: true },
    pro_1690: { id: 'pro_1690', name: 'מנוי מפיקים ומוסדות (שנתי)', priceNis: 1690, yemotEnabled: true, aiHostEnabled: true }
};

// הגדרות מנוע השדרן ההיברידי ואשף ה-AI
const GEMINI_API_KEY = String(process.env.GEMINI_API_KEY || '').trim();
const GEMINI_TEXT_MODEL = String(process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash').trim();
const GEMINI_TTS_MODEL = String(process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts').trim();
const GEMINI_VOICE_NAME = String(process.env.GEMINI_VOICE_NAME || 'Fenrir').trim();
const MAX_AI_CLIPS_PER_ROOM = 90;

const DEFAULT_HOUSES = [
    { id: 1, name: 'אבא, אמא ונועה', shortName: 'אבא ואמא', icon: '👑', color: '#f59e0b', score: 0 },
    { id: 2, name: 'הדסה ואליאב', shortName: 'הדסה ואליאב', icon: '🎶', color: '#3b82f6', score: 0 },
    { id: 3, name: 'שרה ומשה', shortName: 'שרה ומשה', icon: '📜', color: '#10b981', score: 0 },
    { id: 4, name: 'הודיה', shortName: 'הודיה', icon: '💖', color: '#ec4899', score: 0 },
    { id: 5, name: 'ישראל מאיר וחנה', shortName: 'ישראל וחנה', icon: '📚', color: '#8b5cf6', score: 0 },
    { id: 6, name: 'יוסף חיים', shortName: 'יוסף חיים', icon: '✈️', color: '#06b6d4', score: 0 },
    { id: 7, name: 'שלמה יצחק', shortName: 'שלמה יצחק', icon: '👨‍🍳', color: '#f97316', score: 0 },
    { id: 8, name: 'פנחס מנחם ומרית', shortName: 'פנחס ומרית', icon: '🤖', color: '#6366f1', score: 0 },
    { id: 9, name: 'חווה ושמואל', shortName: 'חווה ושמואל', icon: '🚴‍♂️', color: '#14b8a6', score: 0 },
    { id: 10, name: 'אבישג ושמעון', shortName: 'אבישג ושמעון', icon: '🏙️', color: '#e11d48', score: 0 }
];

// תבנית קבוצות נקייה לחדרים מסחריים חדשים ולחדר ההדגמה DEMO (ללא מידע פרטי)
const DEFAULT_COMMERCIAL_TEAMS = [
    { id: 1, name: 'קבוצה 1 • האלופים', shortName: 'קבוצה 1', icon: '👑', color: '#f59e0b', score: 0 },
    { id: 2, name: 'קבוצה 2 • הכוכבים', shortName: 'קבוצה 2', icon: '🌟', color: '#3b82f6', score: 0 },
    { id: 3, name: 'קבוצה 3 • הברקים', shortName: 'קבוצה 3', icon: '⚡', color: '#10b981', score: 0 },
    { id: 4, name: 'קבוצה 4 • המנצחים', shortName: 'קבוצה 4', icon: '🏆', color: '#ec4899', score: 0 },
    { id: 5, name: 'קבוצה 5 • האריות', shortName: 'קבוצה 5', icon: '🦁', color: '#8b5cf6', score: 0 },
    { id: 6, name: 'קבוצה 6 • המטאורים', shortName: 'קבוצה 6', icon: '🚀', color: '#06b6d4', score: 0 },
    { id: 7, name: 'קבוצה 7 • השמחים', shortName: 'קבוצה 7', icon: '🎉', color: '#f97316', score: 0 },
    { id: 8, name: 'קבוצה 8 • היהלומים', shortName: 'קבוצה 8', icon: '💎', color: '#6366f1', score: 0 }
];

const INDIVIDUAL_ICON_PALETTE = [
    '🌟', '🔥', '🚀', '🎯', '🦁', '⚡', '💎', '🎵',
    '🏆', '🌈', '🎉', '👑', '🦊', '🐼', '🎸', '🏅'
];

const INDIVIDUAL_COLOR_PALETTE = [
    '#f59e0b', '#3b82f6', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4',
    '#f97316', '#6366f1', '#14b8a6', '#e11d48', '#eab308', '#22c55e',
    '#0ea5e9', '#a855f7'
];

// קידומות טלפון וירטואליות לסימולטור ולקליקרים בסמארטפון (/play) – עד 250+ משתתפים
const WEB_VIRTUAL_PHONE_PREFIX = '05999900';
const WEB_LARGE_VIRTUAL_PREFIX = '059998';

// ============================================================================
// 2. מנוע החדרים המבודדים (Multi-Room Engine – Map<roomCode, RoomSession>)
// ============================================================================
const activeRooms = new Map();
const phoneToRoomMemory = new Map(); // normalizedPhone -> { roomCode, updatedAt }
const lastCheerByClient = new WeakMap();
let clientIdSequence = 1;

function sanitizeRoomCode(raw) {
    return String(raw || '').replace(/[^0-9A-Za-z_-]/g, '').trim().slice(0, 12);
}

function generateUniqueRoomCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = String(1000 + Math.floor(Math.random() * 9000));
        if (!activeRooms.has(candidate) && candidate !== DEFAULT_ROOM_CODE && candidate !== DEMO_ROOM_CODE) {
            return candidate;
        }
    }
    return String(100000 + Math.floor(Math.random() * 900000));
}

/**
 * יוצר אובייקט חדר מבודד לחלוטין (RoomSession) עבור לקוח/אירוע
 */
function createRoomSession(roomCode, options = {}) {
    const code = sanitizeRoomCode(roomCode) || generateUniqueRoomCode();
    const now = Date.now();
    const isMainPrivateRoom = code === DEFAULT_ROOM_CODE;
    const isDemoRoom = Boolean(options.isDemo || code === DEMO_ROOM_CODE);
    const participantMode = options.participantMode === 'individuals' ? 'individuals' : 'teams';
    const isPaid = Boolean(options.paid || isMainPrivateRoom);
    const isPreviewOnly = options.previewOnly !== undefined
        ? Boolean(options.previewOnly)
        : (isDemoRoom || !isPaid);

    let initialHouses;
    if (Array.isArray(options.houses)) {
        initialHouses = options.houses.map((h) => ({ ...h, phones: Array.isArray(h.phones) ? h.phones.slice() : [] }));
    } else if (participantMode === 'individuals') {
        initialHouses = [];
    } else if (isMainPrivateRoom) {
        initialHouses = DEFAULT_HOUSES.map((h) => ({ ...h, phones: [] }));
    } else {
        initialHouses = DEFAULT_COMMERCIAL_TEAMS.map((h) => ({ ...h, phones: [] }));
    }

    const room = {
        code,
        hostTitle: String(
            options.hostTitle ||
            (isMainPrivateRoom ? 'משפחת תורג׳מן (חדר ראשי)' : isDemoRoom ? 'חדר הצצה חי (DEMO)' : 'האירוע שלי')
        ).slice(0, 60),
        eventPreset: String(options.eventPreset || (isMainPrivateRoom ? 'hanukkah' : 'birthday_barmitzvah')).slice(0, 32),
        honoreeName: String(options.honoreeName || '').slice(0, 40),
        participantMode,
        plan: String(options.plan || 'studio_499'),
        paid: isPaid,
        previewOnly: isPreviewOnly,
        maxPreviewQuestions: MAX_PREVIEW_QUESTIONS,
        isDemo: isDemoRoom,
        ownerEmail: String(options.ownerEmail || '').trim().toLowerCase().slice(0, 80),
        createdAt: now,
        lastActivityAt: now,
        lobbyBroadcastTimer: null,

        gameState: {
            pin: String(options.pin || (isMainPrivateRoom ? (process.env.FAMILY_PIN || '2026') : code)).trim(),
            phoneNumber: String(options.phoneNumber || process.env.GAME_PHONE || '077-532-9536').trim(),
            phoneExt: String(options.phoneExt || process.env.GAME_EXT || '7').trim(),
            meetFallbackUrl: String(options.meetFallbackUrl || process.env.MEET_FALLBACK_URL || '').trim(),
            participantMode,
            houses: initialHouses,
            phoneToHouseId: new Map(), // normalizedPhone -> houseId

            showPaused: false,
            pausedAt: null,
            pauseReason: '',

            screen: {
                phase: 'idle', // idle | reading | answering | revealed | buzzer_waiting | buzzer_locked | podium
                stageId: null,
                stageTitle: '',
                stageTheme: '',
                questionTag: '',
                questionTitle: '',
                questionText: '',
                options: [],
                isGolden: false,
                isPoll: false,
                durationSec: 10,
                readDelaySec: 8,
                extraTimeLabel: '',
                phaseStartedAt: null,
                paused: false,
                pauseReason: '',
                reveal: null,
                buzzerWinner: null
            }
        },

        currentRound: {
            active: false,
            paused: false,
            pausedAt: null,
            mode: 'quiz', // 'quiz' | 'buzzer'
            roundId: null,
            questionTitle: '',
            startTime: null,
            correctAnswer: null,
            responsesByPhone: new Map(),
            responsesByHouseId: new Map()
        },

        activeYemotCalls: new Map(),
        phonePresenceMap: new Map(),
        recentYemotEvents: [],

        aiVoiceCache: new Map(),
        aiPrecacheInFlight: false
    };

    activeRooms.set(code, room);
    return room;
}

function getRoom(roomCode) {
    const code = sanitizeRoomCode(roomCode);
    if (!code) return null;
    const room = activeRooms.get(code) || null;
    if (room) room.lastActivityAt = Date.now();
    return room;
}

function getOrCreateRoom(roomCode, options = {}) {
    const code = sanitizeRoomCode(roomCode) || DEFAULT_ROOM_CODE;
    const existing = activeRooms.get(code);
    if (existing) {
        existing.lastActivityAt = Date.now();
        return existing;
    }
    return createRoomSession(code, options);
}

function getClientRoom(ws) {
    return getOrCreateRoom((ws && ws.roomCode) || DEFAULT_ROOM_CODE);
}

function rememberPhoneRoom(phone, roomCode) {
    const clean = normalizePhone(phone);
    if (!clean || clean === 'unknown' || clean.length < 7) return;
    phoneToRoomMemory.set(clean, {
        roomCode: String(roomCode),
        updatedAt: Date.now()
    });
}

function getRememberedRoomForPhone(phone) {
    const clean = normalizePhone(phone);
    if (!clean || clean === 'unknown') return null;
    const rec = phoneToRoomMemory.get(clean);
    if (!rec) return null;
    if (Date.now() - rec.updatedAt > PHONE_ROOM_MEMORY_TTL_MS) {
        phoneToRoomMemory.delete(clean);
        return null;
    }
    const room = getRoom(rec.roomCode);
    if (!room) {
        phoneToRoomMemory.delete(clean);
        return null;
    }
    return room;
}

// ============================================================================
// 2B. מנוע גיבוי ושחזור חדרים אוטומטי (Upstash Redis REST + קובץ מקומי)
// ============================================================================
let persistTimer = null;
let lastPersistAt = null;
let lastPersistMode = 'none';

function serializeRoomsSnapshot() {
    const roomsArr = [];
    activeRooms.forEach((room) => {
        if (room.isDemo) return;
        roomsArr.push({
            code: room.code,
            hostTitle: room.hostTitle,
            eventPreset: room.eventPreset,
            honoreeName: room.honoreeName,
            participantMode: room.participantMode || 'teams',
            plan: room.plan,
            paid: Boolean(room.paid),
            previewOnly: Boolean(room.previewOnly),
            ownerEmail: room.ownerEmail,
            createdAt: room.createdAt,
            lastActivityAt: room.lastActivityAt,
            gameState: {
                pin: room.gameState.pin,
                phoneNumber: room.gameState.phoneNumber,
                phoneExt: room.gameState.phoneExt,
                meetFallbackUrl: room.gameState.meetFallbackUrl,
                houses: room.gameState.houses,
                phoneToHouseEntries: Array.from(room.gameState.phoneToHouseId.entries())
            }
        });
    });

    return {
        version: '6.0-pro',
        savedAt: Date.now(),
        rooms: roomsArr,
        phoneToRoomEntries: Array.from(phoneToRoomMemory.entries())
    };
}

function applyRoomsSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.rooms)) return 0;
    let restoredCount = 0;

    snapshot.rooms.forEach((saved) => {
        if (!saved || !saved.code || saved.code === DEMO_ROOM_CODE) return;
        const room = getOrCreateRoom(saved.code, {
            hostTitle: saved.hostTitle,
            eventPreset: saved.eventPreset,
            honoreeName: saved.honoreeName,
            participantMode: saved.participantMode || 'teams',
            plan: saved.plan,
            paid: saved.paid,
            previewOnly: saved.previewOnly,
            ownerEmail: saved.ownerEmail,
            pin: saved.gameState && saved.gameState.pin,
            phoneNumber: saved.gameState && saved.gameState.phoneNumber,
            phoneExt: saved.gameState && saved.gameState.phoneExt,
            meetFallbackUrl: saved.gameState && saved.gameState.meetFallbackUrl
        });
        if (saved.createdAt) room.createdAt = saved.createdAt;
        if (saved.lastActivityAt) room.lastActivityAt = saved.lastActivityAt;

        if (saved.gameState) {
            if (Array.isArray(saved.gameState.houses) && (saved.gameState.houses.length >= 2 || room.participantMode === 'individuals')) {
                room.gameState.houses = saved.gameState.houses;
            }
            if (Array.isArray(saved.gameState.phoneToHouseEntries)) {
                room.gameState.phoneToHouseId.clear();
                saved.gameState.phoneToHouseEntries.forEach(([phone, hId]) => {
                    const clean = normalizePhone(phone);
                    if (clean !== 'unknown' && hId) {
                        room.gameState.phoneToHouseId.set(clean, Number(hId));
                        rememberPhoneRoom(clean, room.code);
                    }
                });
            }
        }
        restoredCount += 1;
    });

    if (Array.isArray(snapshot.phoneToRoomEntries)) {
        snapshot.phoneToRoomEntries.forEach(([phone, rec]) => {
            if (phone && rec && rec.roomCode && activeRooms.has(rec.roomCode)) {
                phoneToRoomMemory.set(phone, rec);
            }
        });
    }

    return restoredCount;
}

async function persistRoomsSnapshotNow() {
    const payloadStr = JSON.stringify(serializeRoomsSnapshot());
    try {
        fs.writeFileSync(LOCAL_SNAPSHOT_PATH, payloadStr, 'utf8');
        lastPersistAt = Date.now();
        lastPersistMode = 'local';
    } catch (err) {
        console.warn('Local snapshot write skipped:', err.message);
    }

    if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN && typeof fetch === 'function') {
        try {
            const res = await fetch(`${UPSTASH_REDIS_REST_URL}/set/${encodeURIComponent(REDIS_SNAPSHOT_KEY)}`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}`,
                    'Content-Type': 'text/plain; charset=utf-8'
                },
                body: payloadStr
            });
            if (res.ok) {
                lastPersistAt = Date.now();
                lastPersistMode = 'upstash_redis';
            }
        } catch (err) {
            console.warn('Upstash Redis snapshot save error:', err.message);
        }
    }
}

function scheduleRoomsPersist() {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
        persistTimer = null;
        persistRoomsSnapshotNow();
    }, 1500);
}

async function restoreRoomsSnapshot() {
    if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN && typeof fetch === 'function') {
        try {
            const res = await fetch(`${UPSTASH_REDIS_REST_URL}/get/${encodeURIComponent(REDIS_SNAPSHOT_KEY)}`, {
                headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` }
            });
            if (res.ok) {
                const json = await res.json();
                if (json && typeof json.result === 'string' && json.result.length > 2) {
                    const parsed = JSON.parse(json.result);
                    const count = applyRoomsSnapshot(parsed);
                    lastPersistMode = 'upstash_redis_restored';
                    console.log(`Restored ${count} rooms from Upstash Redis.`);
                    return count;
                }
            }
        } catch (err) {
            console.warn('Upstash Redis restore skipped:', err.message);
        }
    }

    try {
        if (fs.existsSync(LOCAL_SNAPSHOT_PATH)) {
            const raw = fs.readFileSync(LOCAL_SNAPSHOT_PATH, 'utf8');
            if (raw && raw.length > 2) {
                const parsed = JSON.parse(raw);
                const count = applyRoomsSnapshot(parsed);
                lastPersistMode = 'local_restored';
                console.log(`Restored ${count} rooms from local snapshot.`);
                return count;
            }
        }
    } catch (err) {
        console.warn('Local snapshot restore skipped:', err.message);
    }
    return 0;
}

// יצירת חדר ברירת המחדל + חדר ההצצה המבוקר (DEMO) מיד עם עליית השרת
createRoomSession(DEFAULT_ROOM_CODE, {
    hostTitle: 'משפחת תורג׳מן (חדר ראשי)',
    eventPreset: 'hanukkah',
    participantMode: 'teams',
    paid: true,
    previewOnly: false
});

createRoomSession(DEMO_ROOM_CODE, {
    hostTitle: 'חדר הצצה חי (DEMO)',
    eventPreset: 'birthday_barmitzvah',
    participantMode: 'teams',
    pin: '1234',
    isDemo: true,
    paid: false,
    previewOnly: true
});

// ============================================================================
// 2C. מנוע הזדהות לקוחות (Google + OTP במייל) ושליחת מיילים אוטומטית (Resend)
// ============================================================================
const emailOtpStore = new Map(); // email -> { code, expiresAt, attempts }

function base64UrlEncode(str) {
    return Buffer.from(str, 'utf8').toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(padded, 'base64').toString('utf8');
}

function isAdminEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    return Boolean(clean && ADMIN_EMAILS.includes(clean));
}

function createSessionToken(user) {
    const payload = {
        email: String(user.email || '').trim().toLowerCase(),
        name: String(user.name || '').trim().slice(0, 60),
        picture: String(user.picture || '').trim().slice(0, 300),
        isAdmin: isAdminEmail(user.email),
        exp: Date.now() + 14 * 24 * 60 * 60 * 1000
    };
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
}

function verifySessionToken(token) {
    try {
        const raw = String(token || '').trim();
        const parts = raw.split('.');
        if (parts.length !== 2) return null;
        const [encoded, sig] = parts;
        const expected = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
        if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
            return null;
        }
        const payload = JSON.parse(base64UrlDecode(encoded));
        if (!payload || !payload.email || Date.now() > Number(payload.exp || 0)) {
            return null;
        }
        payload.isAdmin = isAdminEmail(payload.email);
        return payload;
    } catch (err) {
        return null;
    }
}

function getAuthUserFromRequest(req) {
    const authHdr = String((req.headers && req.headers.authorization) || '').trim();
    const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
    const token = bearer || String((req.headers && req.headers['x-auth-token']) || (req.query && req.query.token) || '').trim();
    return token ? verifySessionToken(token) : null;
}

function getRequestBaseUrl(req) {
    const proto = String((req.headers && req.headers['x-forwarded-proto']) || req.protocol || 'https').split(',')[0].trim();
    const host = req.get('host');
    return `${proto}://${host}`;
}

async function sendResendEmail({ to, subject, html }) {
    const cleanTo = String(to || '').trim().toLowerCase();
    if (!cleanTo || !cleanTo.includes('@') || !RESEND_API_KEY || typeof fetch !== 'function') {
        return { sent: false, reason: RESEND_API_KEY ? 'invalid_recipient' : 'no_api_key' };
    }

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${RESEND_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: MAIL_FROM,
                to: [cleanTo],
                reply_to: SUPPORT_EMAIL,
                subject,
                html
            }),
            signal: controller.signal
        });
        clearTimeout(timer);
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            console.warn('Resend email failed:', res.status, errTxt.slice(0, 140));
            return { sent: false, reason: `http_${res.status}` };
        }
        return { sent: true };
    } catch (err) {
        console.warn('Resend email error:', err.message);
        return { sent: false, reason: err.message };
    }
}

function buildWelcomeEventEmailHtml(ev) {
    const safeTitle = String(ev.hostTitle || 'האירוע שלך').replace(/</g, '&lt;');
    const modeLabel = ev.participantMode === 'individuals'
        ? 'מצב קהל גדול / יחידים (עד 250 משתתפים)'
        : 'מצב קבוצות / משפחות (2–20 קבוצות)';

    return `
        <div dir="rtl" style="font-family: Arial, Heebo, sans-serif; background:#f8fafc; padding:24px; color:#0f172a; line-height:1.7;">
            <div style="max-width:600px; margin:0 auto; background:#ffffff; border-radius:20px; border:2px solid #f59e0b; overflow:hidden; box-shadow:0 12px 32px rgba(15,23,42,0.12);">
                <div style="background:linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%); color:#fef08a; padding:24px; text-align:center;">
                    <div style="font-size:32px;">🎉✨</div>
                    <h1 style="margin:6px 0 4px; font-size:24px;">האולפן האישי שלך מוכן באור האירוע!</h1>
                    <div style="font-size:15px; color:#e2e8f0;">${safeTitle}</div>
                </div>
                <div style="padding:24px;">
                    <p style="font-size:15px; margin-top:0;">שלום וברכה! פתחנו עבורך אולפן שידור אישי ומוכן למשחק. הנה הקישורים הישירים שלך:</p>
                    <div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:14px; padding:14px 16px; margin:16px 0;">
                        <div>🔑 <strong>קוד כניסה לאורחים:</strong> ${ev.pin}</div>
                        <div>👥 <strong>שיטת משחק:</strong> ${modeLabel}</div>
                        <div>💎 <strong>סטטוס:</strong> ${ev.paid ? 'אירוע מלא ופתוח ✅' : 'טיוטה להכנה והצצה (3 שאלות)'}</div>
                    </div>

                    <ul style="padding-right:18px; margin:0 0 18px; font-size:14px;">
                        <li style="margin-bottom:8px;"><strong>🖥️ מסך האולפן שלך (למקרן / טלוויזיה):</strong><br><a href="${ev.studioUrl}" style="color:#2563eb;">${ev.studioUrl}</a></li>
                        <li style="margin-bottom:8px;"><strong>📱 שלט קליקר חי לאורחים בסמארטפון:</strong><br><a href="${ev.playUrl}" style="color:#059669;">${ev.playUrl}</a></li>
                        <li style="margin-bottom:8px;"><strong>☎️ רישום מהיר לבעלי טלפון כשר:</strong><br><a href="${ev.registerUrl}" style="color:#0284c7;">${ev.registerUrl}</a></li>
                        <li style="margin-bottom:8px;"><strong>🛋️ שלט-ספה מהטלפון שלך (4 כפתורים):</strong><br><a href="${ev.remoteUrl}" style="color:#7c3aed;">${ev.remoteUrl}</a></li>
                    </ul>

                    <div style="margin-top:22px; padding-top:14px; border-top:1px solid #e2e8f0; font-size:12px; color:#64748b; text-align:center;">
                        לכל שאלה אנחנו כאן בשבילך: <a href="mailto:${SUPPORT_EMAIL}" style="color:#2563eb;">${SUPPORT_EMAIL}</a><br>
                        צוות אור האירוע 🎙️
                    </div>
                </div>
            </div>
        </div>
    `;
}

async function sendWelcomeEventEmail(toEmail, ev) {
    if (!toEmail || !ev) return { sent: false, reason: 'missing_data' };
    return sendResendEmail({
        to: toEmail,
        subject: `🎉 האולפן שלך "${ev.hostTitle}" מוכן באור האירוע!`,
        html: buildWelcomeEventEmailHtml(ev)
    });
}

async function sendOtpLoginEmail(toEmail, code) {
    return sendResendEmail({
        to: toEmail,
        subject: `🔐 קוד ההתחברות שלך לאור האירוע: ${code}`,
        html: `
            <div dir="rtl" style="font-family: Arial, Heebo, sans-serif; padding:24px; background:#f8fafc; color:#0f172a; text-align:center;">
                <div style="max-width:440px; margin:0 auto; background:#ffffff; border-radius:18px; border:2px solid #f59e0b; padding:24px;">
                    <h2 style="margin-top:0; color:#1e3a8a;">🔐 קוד כניסה לאולפן האישי</h2>
                    <p style="font-size:14px;">הזינו את הקוד החד-פעמי הבא (תקף ל-10 דקות):</p>
                    <div style="font-size:34px; font-weight:900; letter-spacing:8px; color:#0f172a; background:#fef3c7; border-radius:12px; padding:14px; margin:16px 0;">${code}</div>
                    <p style="font-size:12px; color:#64748b;">אם לא ביקשתם להתחבר, ניתן להתעלם מהודעה זו.</p>
                </div>
            </div>
        `
    });
}

// ============================================================================
// 2D. מנוע Workspace Bootstrap (v6.0 Pro – אפס התעסקות של לקוח ב"חדרים"!)
// ============================================================================
function listEventsForUser(user, baseUrl) {
    const owned = [];
    const othersForAdmin = [];
    const userEmail = String((user && user.email) || '').trim().toLowerCase();

    activeRooms.forEach((room) => {
        if (room.isDemo) return;
        const isMine = Boolean(userEmail && room.ownerEmail && room.ownerEmail.toLowerCase() === userEmail);
        if (isMine) {
            owned.push(buildEventResponsePayload(room, baseUrl));
        } else if (user && user.isAdmin) {
            othersForAdmin.push(buildEventResponsePayload(room, baseUrl));
        }
    });

    const sortByRecent = (a, b) => (b.lastActivityAt || b.createdAt || 0) - (a.lastActivityAt || a.createdAt || 0);
    owned.sort(sortByRecent);
    othersForAdmin.sort(sortByRecent);

    return {
        owned,
        allVisible: user && user.isAdmin ? owned.concat(othersForAdmin) : owned
    };
}

function bootstrapUserWorkspace(user, baseUrl, preferredRoomCode = '') {
    if (!user || !user.email) return null;

    const cleanPreferred = sanitizeRoomCode(preferredRoomCode);
    let { owned, allVisible } = listEventsForUser(user, baseUrl);
    let createdAuto = false;
    let activeEvent = null;

    // אם הלקוח ביקש לעבור לאירוע ספציפי שלו (או שהמנהל ביקש אירוע קיים)
    if (cleanPreferred) {
        activeEvent = allVisible.find((ev) => ev.roomCode === cleanPreferred) || null;
    }

    // אם אין ללקוח שום אירוע עדיין (כניסה ראשונה עם Google!) – יוצרים אוטומטית מאחורי הקלעים!
    if (!activeEvent && owned.length === 0 && !user.isAdmin) {
        const displayName = String(user.name || '').trim();
        const autoTitle = displayName ? `האירוע של ${displayName}` : 'האירוע שלי';
        const newRoom = createRoomSession(generateUniqueRoomCode(), {
            hostTitle: autoTitle.slice(0, 60),
            eventPreset: 'birthday_barmitzvah',
            honoreeName: displayName.slice(0, 40),
            participantMode: 'teams',
            ownerEmail: user.email,
            plan: 'studio_499',
            paid: false,
            previewOnly: true
        });
        scheduleRoomsPersist();
        createdAuto = true;

        const refreshed = listEventsForUser(user, baseUrl);
        owned = refreshed.owned;
        allVisible = refreshed.allVisible;
        activeEvent = buildEventResponsePayload(newRoom, baseUrl);

        // שליחת מייל ברוכים הבאים ברקע בלי לעכב את הכניסה לאולפן
        sendWelcomeEventEmail(user.email, activeEvent).catch(() => {});
    }

    if (!activeEvent) {
        // למנהל: אם עדיין אין לו אירוע אישי, פותחים אוטומטית את האירוע האחרון או את חדר 2026
        activeEvent = owned[0] || allVisible.find((ev) => ev.roomCode === DEFAULT_ROOM_CODE) || allVisible[0] || null;
    }

    if (!activeEvent) {
        const fallbackRoom = createRoomSession(generateUniqueRoomCode(), {
            hostTitle: user.name ? `האירוע של ${user.name}` : 'האירוע שלי',
            eventPreset: 'birthday_barmitzvah',
            participantMode: 'teams',
            ownerEmail: user.email,
            plan: 'studio_499',
            paid: Boolean(user.isAdmin),
            previewOnly: !Boolean(user.isAdmin)
        });
        scheduleRoomsPersist();
        createdAuto = true;
        const refreshed = listEventsForUser(user, baseUrl);
        allVisible = refreshed.allVisible;
        activeEvent = buildEventResponsePayload(fallbackRoom, baseUrl);
    }

    return {
        createdAuto,
        activeEvent,
        events: allVisible,
        isAdmin: Boolean(user.isAdmin),
        plans: PLAN_CATALOG
    };
}

// ============================================================================
// 3. כלי עזר מבודדים לחדר (טלפונים, קהל גדול עד 250, שידור ממוקד, לובי חי ו-WebRTC)
// ============================================================================
function normalizePhone(raw) {
    if (!raw) return 'unknown';
    let digits = String(raw).replace(/\D/g, '');
    if (digits.startsWith('972')) {
        digits = '0' + digits.slice(3);
    }
    return digits || 'unknown';
}

function makeVirtualPhoneForHouse(houseId) {
    const id = Number(houseId);
    if (id >= 1 && id <= 99) {
        return WEB_VIRTUAL_PHONE_PREFIX + String(id).padStart(2, '0');
    }
    return WEB_LARGE_VIRTUAL_PREFIX + String(id).padStart(4, '0');
}

function resolveHouseIdFromPhone(room, phone) {
    const clean = normalizePhone(phone);
    if (clean.startsWith(WEB_VIRTUAL_PHONE_PREFIX) && clean.length === 10) {
        const id = parseInt(clean.slice(-2), 10);
        if (id >= 1 && id <= 99) return id;
    }
    if (clean.startsWith(WEB_LARGE_VIRTUAL_PREFIX) && clean.length === 10) {
        const id = parseInt(clean.slice(-4), 10);
        if (id >= 1 && id <= MAX_PLAYERS) return id;
    }
    if (room && room.gameState.phoneToHouseId.has(clean)) {
        return room.gameState.phoneToHouseId.get(clean);
    }
    return null;
}

function getHouseById(room, houseId) {
    if (!room) return null;
    return room.gameState.houses.find((h) => Number(h.id) === Number(houseId)) || null;
}

/**
 * יצירה או איתור אוטומטי של שחקן יחיד בחדר "קהל גדול / יחידים" (עד 250 משתתפים)
 */
function ensureIndividualPlayer(room, { playerName, phone } = {}) {
    if (!room) return null;
    const gs = room.gameState;
    const cleanPhone = phone ? normalizePhone(phone) : '';

    if (cleanPhone && cleanPhone !== 'unknown') {
        const existingId = resolveHouseIdFromPhone(room, cleanPhone);
        if (existingId) {
            const byPhone = getHouseById(room, existingId);
            if (byPhone) return byPhone;
        }
    }

    const cleanName = String(playerName || '').trim().slice(0, 28);
    if (cleanName) {
        const byName = gs.houses.find((h) => String(h.name || '').trim().toLowerCase() === cleanName.toLowerCase());
        if (byName) {
            if (cleanPhone && cleanPhone !== 'unknown' && cleanPhone.length >= 7) {
                mapSinglePhoneInState(room, cleanPhone, byName.id);
            }
            return byName;
        }
    }

    if (gs.houses.length >= MAX_PLAYERS) {
        return null;
    }

    const maxId = gs.houses.reduce((m, h) => Math.max(m, Number(h.id) || 0), 0);
    const nextId = maxId + 1;
    const finalName = cleanName || (cleanPhone && cleanPhone.length >= 4 ? `שחקן ${cleanPhone.slice(-4)}` : `שחקן ${nextId}`);
    const newPlayer = {
        id: nextId,
        name: finalName,
        shortName: finalName.slice(0, 15),
        icon: INDIVIDUAL_ICON_PALETTE[(nextId - 1) % INDIVIDUAL_ICON_PALETTE.length],
        color: INDIVIDUAL_COLOR_PALETTE[(nextId - 1) % INDIVIDUAL_COLOR_PALETTE.length],
        score: 0,
        phones: []
    };

    gs.houses.push(newPlayer);
    if (cleanPhone && cleanPhone !== 'unknown' && cleanPhone.length >= 7) {
        mapSinglePhoneInState(room, cleanPhone, newPlayer.id);
    }
    scheduleRoomsPersist();
    return newPlayer;
}

function findClientByIdInRoom(room, clientId) {
    if (!room || !clientId) return null;
    for (const client of wss.clients) {
        if (
            client.readyState === WebSocket.OPEN &&
            client.roomCode === room.code &&
            client.clientId === clientId
        ) {
            return client;
        }
    }
    return null;
}

function safeSend(ws, payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
        ws.send(JSON.stringify(payload));
    } catch (err) {
        console.error('WS send error:', err.message);
    }
}

function broadcastToRoomRole(room, role, payload, excludeWs = null) {
    if (!room) return;
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (
            client !== excludeWs &&
            client.readyState === WebSocket.OPEN &&
            client.roomCode === room.code &&
            client.role === role
        ) {
            try {
                client.send(msg);
            } catch (err) {
                console.error('Role broadcast error:', err.message);
            }
        }
    });
}

function getSortedResponses(room) {
    if (!room) return [];
    const list = Array.from(room.currentRound.responsesByPhone.values())
        .sort((a, b) => a.elapsedMs - b.elapsedMs);
    return list.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function getOnlinePlayersSummary(room) {
    const players = [];
    if (!room) return players;
    wss.clients.forEach((client) => {
        if (
            client.readyState === WebSocket.OPEN &&
            client.roomCode === room.code &&
            client.role === 'player' &&
            client.houseId
        ) {
            const house = getHouseById(room, client.houseId);
            players.push({
                clientId: client.clientId,
                houseId: client.houseId,
                houseName: house ? house.name : `שחקן ${client.houseId}`,
                houseShortName: house ? house.shortName : `שחקן ${client.houseId}`,
                houseIcon: house ? house.icon : '📱',
                playerName: client.playerName || (house ? house.shortName : ''),
                rtcJoined: Boolean(client.rtcJoined),
                videoActive: Boolean(client.videoActive),
                micActive: Boolean(client.micActive)
            });
        }
    });
    return players;
}

function getActiveRtcPeers(room, targetRole) {
    const peers = [];
    if (!room) return peers;
    wss.clients.forEach((client) => {
        if (
            client.readyState === WebSocket.OPEN &&
            client.roomCode === room.code &&
            client.rtcJoined &&
            (!targetRole || client.role === targetRole)
        ) {
            const house = client.houseId ? getHouseById(room, client.houseId) : null;
            peers.push({
                peerId: client.clientId,
                role: client.role,
                houseId: client.houseId || null,
                houseName: client.role === 'projector'
                    ? 'אולפן השידור 🎙️'
                    : (house ? house.name : `משתתף ${client.houseId || ''}`),
                houseShortName: client.role === 'projector'
                    ? 'אולפן השידור'
                    : (house ? house.shortName : ''),
                houseIcon: client.role === 'projector' ? '🎙️' : (house ? house.icon : '✈️'),
                playerName: client.playerName || '',
                videoActive: Boolean(client.videoActive),
                micActive: Boolean(client.micActive)
            });
        }
    });
    return peers;
}

function getRoomConnectionCounts(room) {
    let projectors = 0;
    let players = 0;
    let activePhones = 0;

    if (!room) return { projectors, players, activePhones };

    wss.clients.forEach((client) => {
        if (client.readyState !== WebSocket.OPEN || client.roomCode !== room.code) return;
        if (client.role === 'player') {
            players += 1;
        } else if (client.role === 'projector') {
            projectors += 1;
        }
    });

    room.phonePresenceMap.forEach((entry) => {
        if (entry.status === 'connected') activePhones += 1;
    });

    return { projectors, players, activePhones };
}

function recordYemotDiagEvent(room, entry) {
    if (!room) return;
    room.recentYemotEvents.unshift({
        time: new Date().toLocaleTimeString('he-IL', { hour12: false }),
        phone: entry.phone || 'unknown',
        houseName: entry.houseName || 'לא ממופה',
        action: entry.action || '',
        result: entry.result || ''
    });
    if (room.recentYemotEvents.length > 8) {
        room.recentYemotEvents.length = 8;
    }
}

function mapSinglePhoneInState(room, rawPhone, houseId) {
    if (!room) return false;
    const clean = normalizePhone(rawPhone);
    const hId = Number(houseId);
    if (clean === 'unknown' || clean.length < 7 || hId < 1 || hId > MAX_PLAYERS) return false;

    room.gameState.phoneToHouseId.set(clean, hId);
    rememberPhoneRoom(clean, room.code);

    room.gameState.houses.forEach((h) => {
        if (!Array.isArray(h.phones)) h.phones = [];
        h.phones = h.phones.filter((p) => normalizePhone(p) !== clean);
        if (Number(h.id) === hId) {
            h.phones.push(clean);
        }
    });
    return true;
}

function unmapSinglePhoneInState(room, rawPhone) {
    if (!room) return false;
    const clean = normalizePhone(rawPhone);
    if (clean === 'unknown') return false;

    const existed = room.gameState.phoneToHouseId.delete(clean);
    room.gameState.houses.forEach((h) => {
        if (Array.isArray(h.phones)) {
            h.phones = h.phones.filter((p) => normalizePhone(p) !== clean);
        }
    });
    return existed;
}

function buildLobbySnapshot(room) {
    const onlinePlayers = getOnlinePlayersSummary(room);
    const unmappedCallers = [];

    const housePhonesMap = new Map();
    room.gameState.houses.forEach((h) => {
        housePhonesMap.set(h.id, {
            mappedPhones: [],
            connectedPhones: [],
            disconnectedPhones: []
        });
    });

    room.gameState.phoneToHouseId.forEach((houseId, phone) => {
        if (housePhonesMap.has(houseId)) {
            housePhonesMap.get(houseId).mappedPhones.push(phone);
        }
    });

    room.phonePresenceMap.forEach((entry) => {
        const houseId = resolveHouseIdFromPhone(room, entry.phone);
        if (houseId && housePhonesMap.has(houseId)) {
            const bucket = housePhonesMap.get(houseId);
            if (entry.status === 'connected') {
                bucket.connectedPhones.push(entry.phone);
            } else {
                bucket.disconnectedPhones.push(entry.phone);
            }
        } else if (entry.phone && entry.phone !== 'unknown') {
            unmappedCallers.push({
                phone: entry.phone,
                status: entry.status,
                lastSeenAt: entry.lastSeenAt
            });
        }
    });

    unmappedCallers.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'connected' ? -1 : 1;
        return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
    });

    let connectedHousesCount = 0;
    const housesStatus = room.gameState.houses.map((h) => {
        const phoneBucket = housePhonesMap.get(h.id) || {
            mappedPhones: [],
            connectedPhones: [],
            disconnectedPhones: []
        };
        const webPlayers = onlinePlayers.filter((p) => Number(p.houseId) === Number(h.id));
        const phoneConnected = phoneBucket.connectedPhones.length > 0;
        const phoneDisconnected = !phoneConnected && phoneBucket.disconnectedPhones.length > 0;
        const webConnected = webPlayers.length > 0;
        const videoActive = webPlayers.some((p) => p.rtcJoined || p.videoActive);

        let status = 'waiting';
        if (phoneConnected || webConnected) {
            status = 'connected';
            connectedHousesCount += 1;
        } else if (phoneDisconnected) {
            status = 'disconnected';
        }

        return {
            houseId: h.id,
            name: h.name,
            shortName: h.shortName,
            icon: h.icon,
            color: h.color,
            status,
            phoneConnected,
            phoneDisconnected,
            mappedPhones: phoneBucket.mappedPhones,
            connectedPhones: phoneBucket.connectedPhones,
            disconnectedPhones: phoneBucket.disconnectedPhones,
            webConnected,
            videoActive,
            webPlayers
        };
    });

    return {
        roomCode: room.code,
        hostTitle: room.hostTitle,
        participantMode: room.participantMode || 'teams',
        previewOnly: Boolean(room.previewOnly),
        paid: Boolean(room.paid),
        serverTime: Date.now(),
        phoneNumber: room.gameState.phoneNumber,
        phoneExt: room.gameState.phoneExt,
        pin: room.gameState.pin,
        connectedCount: connectedHousesCount,
        totalHouses: room.gameState.houses.length,
        totalMappedPhones: room.gameState.phoneToHouseId.size,
        housesStatus,
        unmappedCallers: unmappedCallers.slice(0, 15)
    };
}

function broadcastLobbyUpdate(room) {
    if (!room || room.lobbyBroadcastTimer) return;
    room.lobbyBroadcastTimer = setTimeout(() => {
        room.lobbyBroadcastTimer = null;
        broadcastToRoomRole(room, 'projector', {
            type: 'LOBBY_UPDATED',
            roomCode: room.code,
            lobby: buildLobbySnapshot(room)
        });
        broadcastRemoteSync(room);
    }, 150);
}

function buildPlayerSyncPayload(room, targetHouseId) {
    const gs = room.gameState;
    const cr = room.currentRound;
    const myVote = targetHouseId ? cr.responsesByHouseId.get(Number(targetHouseId)) || null : null;
    const salonRtcActive = getActiveRtcPeers(room, 'projector').length > 0;

    const sorted = gs.houses.slice().sort((a, b) => Number(b.score || 0) - Number(a.score || 0) || a.id - b.id);
    const myIdx = targetHouseId ? sorted.findIndex((h) => Number(h.id) === Number(targetHouseId)) : -1;
    const myHouseObj = targetHouseId ? getHouseById(room, targetHouseId) : null;
    const compactHouses = gs.houses.length > 25
        ? sorted.slice(0, 20).concat(myHouseObj && myIdx >= 20 ? [myHouseObj] : [])
        : gs.houses;

    return {
        type: 'PLAYER_SYNC',
        roomCode: room.code,
        hostTitle: room.hostTitle,
        eventPreset: room.eventPreset,
        participantMode: room.participantMode || 'teams',
        previewOnly: Boolean(room.previewOnly),
        serverTime: Date.now(),
        houses: compactHouses,
        totalParticipants: gs.houses.length,
        myRank: myIdx >= 0 ? myIdx + 1 : null,
        myScore: myHouseObj ? Number(myHouseObj.score || 0) : 0,
        screen: {
            ...gs.screen,
            paused: Boolean(gs.showPaused || gs.screen.paused),
            pauseReason: gs.pauseReason || gs.screen.pauseReason || ''
        },
        showPaused: Boolean(gs.showPaused),
        roundActive: Boolean(cr.active && !cr.paused && !gs.showPaused),
        roundId: cr.roundId,
        roundMode: cr.mode,
        myVote: myVote ? { answer: myVote.answer, elapsedMs: myVote.elapsedMs } : null,
        onlinePlayersCount: getOnlinePlayersSummary(room).length,
        phoneNumber: gs.phoneNumber,
        phoneExt: gs.phoneExt,
        meetFallbackUrl: gs.meetFallbackUrl || '',
        salonRtcActive
    };
}

function broadcastPlayerSync(room) {
    if (!room) return;
    wss.clients.forEach((client) => {
        if (
            client.readyState === WebSocket.OPEN &&
            client.roomCode === room.code &&
            client.role === 'player'
        ) {
            safeSend(client, buildPlayerSyncPayload(room, client.houseId));
        }
    });
}

function broadcastRemoteSync(room) {
    if (!room) return;
    const lobby = buildLobbySnapshot(room);
    broadcastToRoomRole(room, 'remote', {
        type: 'REMOTE_SYNC',
        roomCode: room.code,
        hostTitle: room.hostTitle,
        showPaused: Boolean(room.gameState.showPaused),
        phase: room.gameState.screen.phase || 'idle',
        stageTitle: room.gameState.screen.stageTitle || '',
        connectedCount: lobby.connectedCount,
        totalHouses: lobby.totalHouses,
        participantMode: room.participantMode || 'teams'
    });
}

function buildInitialSyncPayload(room, ws) {
    return {
        type: 'SYNC_STATE',
        roomCode: room.code,
        hostTitle: room.hostTitle,
        eventPreset: room.eventPreset,
        participantMode: room.participantMode || 'teams',
        paid: Boolean(room.paid),
        previewOnly: Boolean(room.previewOnly),
        maxPreviewQuestions: room.maxPreviewQuestions || MAX_PREVIEW_QUESTIONS,
        clientId: ws.clientId,
        serverTime: Date.now(),
        active: room.currentRound.active,
        showPaused: room.gameState.showPaused,
        roundId: room.currentRound.roundId,
        allVotes: getSortedResponses(room),
        onlinePlayers: getOnlinePlayersSummary(room),
        lobby: buildLobbySnapshot(room),
        pin: room.gameState.pin,
        phoneNumber: room.gameState.phoneNumber,
        phoneExt: room.gameState.phoneExt,
        meetFallbackUrl: room.gameState.meetFallbackUrl,
        houses: room.gameState.houses
    };
}

function listMp3Files(dirPath, publicPrefix) {
    try {
        if (!fs.existsSync(dirPath)) return [];
        return fs.readdirSync(dirPath)
            .filter((name) => name.toLowerCase().endsWith('.mp3'))
            .sort((a, b) => a.localeCompare(b, 'he'))
            .map((filename) => {
                let sizeBytes = 0;
                try {
                    sizeBytes = fs.statSync(path.join(dirPath, filename)).size;
                } catch (e) {}
                return {
                    name: filename,
                    label: filename.replace(/\.mp3$/i, '').replace(/[_-]+/g, ' '),
                    url: `${publicPrefix}/${encodeURIComponent(filename)}`,
                    sizeMB: Number((sizeBytes / (1024 * 1024)).toFixed(2))
                };
            });
    } catch (err) {
        return [];
    }
}

function setShowPausedState(room, paused, reason = '') {
    if (!room) return;
    const gs = room.gameState;
    const cr = room.currentRound;
    const nextPaused = Boolean(paused);
    const now = Date.now();

    if (nextPaused && !gs.showPaused) {
        gs.showPaused = true;
        gs.pausedAt = now;
        gs.pauseReason = String(reason || '').trim();
        gs.screen.paused = true;
        gs.screen.pauseReason = gs.pauseReason;

        if (cr.active) {
            cr.paused = true;
            cr.pausedAt = now;
        }
    } else if (!nextPaused && gs.showPaused) {
        const pauseDeltaMs = Math.max(0, now - (gs.pausedAt || now));
        if (cr.startTime) {
            cr.startTime += pauseDeltaMs;
        }
        if (gs.screen.phaseStartedAt) {
            gs.screen.phaseStartedAt += pauseDeltaMs;
        }

        gs.showPaused = false;
        gs.pausedAt = null;
        gs.pauseReason = '';
        gs.screen.paused = false;
        gs.screen.pauseReason = '';
        cr.paused = false;
        cr.pausedAt = null;
    } else {
        gs.screen.paused = nextPaused;
        if (reason !== undefined) {
            gs.pauseReason = String(reason || '').trim();
            gs.screen.pauseReason = gs.pauseReason;
        }
    }

    broadcastPlayerSync(room);
    broadcastRemoteSync(room);
}

function registerIncomingVote(room, { phone, houseId, answer, source }) {
    if (!room) return { accepted: false, reason: 'no_room' };
    const gs = room.gameState;
    const cr = room.currentRound;
    const digit = String(answer || '').trim();
    const isBuzzer = cr.mode === 'buzzer';

    if (isBuzzer) {
        if (!/^[0-9]$/.test(digit)) {
            return { accepted: false, reason: 'invalid_digit' };
        }
    } else if (!['1', '2', '3', '4'].includes(digit)) {
        return { accepted: false, reason: 'invalid_digit' };
    }

    if (gs.showPaused || cr.paused) {
        return { accepted: false, reason: 'paused' };
    }

    if (!cr.active) {
        return { accepted: false, reason: 'round_closed' };
    }

    const cleanPhone = phone ? normalizePhone(phone) : makeVirtualPhoneForHouse(houseId);
    const resolvedHouseId = houseId ? Number(houseId) : resolveHouseIdFromPhone(room, cleanPhone);

    const isDuplicateByPhone = cr.responsesByPhone.has(cleanPhone);
    const isDuplicateByHouse = resolvedHouseId && cr.responsesByHouseId.has(resolvedHouseId);

    if (isDuplicateByPhone || isDuplicateByHouse) {
        const house = resolvedHouseId ? getHouseById(room, resolvedHouseId) : null;
        broadcastToRoomRole(room, 'projector', {
            type: 'DUPLICATE_VOTE',
            roomCode: room.code,
            roundId: cr.roundId,
            phone: cleanPhone,
            houseId: resolvedHouseId,
            houseName: house ? house.shortName : null,
            source: source || 'phone'
        });
        return { accepted: false, reason: 'duplicate', houseId: resolvedHouseId };
    }

    const now = Date.now();
    const elapsedMs = Math.max(1, now - (cr.startTime || now));
    const entry = {
        phone: cleanPhone,
        houseId: resolvedHouseId || null,
        answer: isBuzzer ? '1' : digit,
        rawDigit: digit,
        elapsedMs,
        timestamp: now,
        source: source || 'phone'
    };

    cr.responsesByPhone.set(cleanPhone, entry);
    if (resolvedHouseId) {
        cr.responsesByHouseId.set(resolvedHouseId, entry);
    }

    const sorted = getSortedResponses(room);
    const myEntry = sorted.find((r) => r.phone === cleanPhone) || entry;

    broadcastToRoomRole(room, 'projector', {
        type: 'VOTE_RECEIVED',
        roomCode: room.code,
        roundId: cr.roundId,
        vote: myEntry,
        allVotes: sorted
    });

    if (isBuzzer) {
        cr.active = false;
        const house = resolvedHouseId ? getHouseById(room, resolvedHouseId) : null;
        gs.screen.phase = 'buzzer_locked';
        gs.screen.buzzerWinner = {
            houseId: resolvedHouseId,
            houseName: house ? house.name : cleanPhone,
            houseIcon: house ? house.icon : '🚨',
            elapsedMs
        };
        broadcastPlayerSync(room);
    }

    return { accepted: true, entry: myEntry };
}

function markPhoneConnected(room, phone, callId) {
    if (!room || !phone || phone === 'unknown') return false;
    const now = Date.now();
    let rec = room.phonePresenceMap.get(phone);
    let changed = false;

    if (!rec) {
        rec = {
            phone,
            status: 'connected',
            lastSeenAt: now,
            disconnectedAt: null,
            callIds: new Set([callId])
        };
        room.phonePresenceMap.set(phone, rec);
        changed = true;
    } else {
        if (rec.status !== 'connected') changed = true;
        rec.status = 'connected';
        rec.lastSeenAt = now;
        rec.disconnectedAt = null;
        rec.callIds.add(callId);
    }

    return changed;
}

function markPhoneCallEnded(room, phone, callId) {
    if (!room || !phone || phone === 'unknown') return false;
    const rec = room.phonePresenceMap.get(phone);
    if (!rec) return false;

    rec.callIds.delete(callId);
    if (rec.callIds.size === 0 && rec.status === 'connected') {
        rec.status = 'disconnected';
        rec.disconnectedAt = Date.now();
        return true;
    }
    return false;
}

// ============================================================================
// 3B. מנוע השדרן ההיברידי + אשף יצירת משחק ב-60 שניות (Gemini REST + Fallback)
// ============================================================================
function sanitizeAiClipKey(raw) {
    return String(raw || '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, 64);
}

function pcm16ToWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1) {
    if (!Buffer.isBuffer(pcmBuffer) || pcmBuffer.length === 0) return pcmBuffer;
    if (pcmBuffer.length >= 4 && pcmBuffer.toString('ascii', 0, 4) === 'RIFF') {
        return pcmBuffer;
    }
    const bitsPerSample = 16;
    const byteRate = sampleRate * channels * (bitsPerSample / 8);
    const blockAlign = channels * (bitsPerSample / 8);
    const dataSize = pcmBuffer.length;
    const header = Buffer.alloc(44);

    header.write('RIFF', 0, 4, 'ascii');
    header.writeUInt32LE(36 + dataSize, 4);
    header.write('WAVE', 8, 4, 'ascii');
    header.write('fmt ', 12, 4, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36, 4, 'ascii');
    header.writeUInt32LE(dataSize, 40);

    return Buffer.concat([header, pcmBuffer]);
}

function storeRoomAiClip(room, clipKey, buffer, mimeType, text) {
    if (!room || !clipKey || !Buffer.isBuffer(buffer) || buffer.length < 128) return null;
    const safeKey = sanitizeAiClipKey(clipKey);
    if (!safeKey) return null;

    if (room.aiVoiceCache.size >= MAX_AI_CLIPS_PER_ROOM) {
        const oldestKey = room.aiVoiceCache.keys().next().value;
        if (oldestKey) room.aiVoiceCache.delete(oldestKey);
    }

    room.aiVoiceCache.set(safeKey, {
        buffer,
        mimeType: mimeType || 'audio/wav',
        text: String(text || ''),
        createdAt: Date.now()
    });
    return `/api/ai/audio/${encodeURIComponent(room.code)}/${encodeURIComponent(safeKey)}`;
}

async function fetchJsonWithTimeout(targetUrl, options = {}, timeoutMs = 11000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(targetUrl, { ...options, signal: controller.signal });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}

async function synthesizeGeminiFenrirTts(transcript, styleDirection = '') {
    if (!GEMINI_API_KEY || typeof fetch !== 'function' || !transcript) return null;

    const baseStyle =
        'Charismatic, warm, living-and-breathing Israeli male prime-time TV game-show host speaking natural Israeli Hebrew (Fenrir persona). ' +
        'Brisk, lively, smiling studio delivery (2 to 4 seconds), natural breaths, zero robotic pauses. ';
    const promptText = `Style direction: ${baseStyle}${styleDirection}\nSpeak ONLY this exact Hebrew line aloud:\n${transcript}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TTS_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    try {
        const json = await fetchJsonWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: promptText }] }],
                generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                        voiceConfig: {
                            prebuiltVoiceConfig: {
                                voiceName: GEMINI_VOICE_NAME
                            }
                        }
                    }
                }
            })
        }, 12000);

        const parts = (json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
        const audioPart = parts.find((p) => p && p.inlineData && p.inlineData.data);
        if (!audioPart) return null;

        const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');
        const mime = String(audioPart.inlineData.mimeType || '').toLowerCase();
        if (mime.includes('mp3') || mime.includes('mpeg')) {
            return { buffer: rawBuf, mimeType: 'audio/mpeg' };
        }
        if (mime.includes('wav')) {
            return { buffer: rawBuf, mimeType: 'audio/wav' };
        }
        return { buffer: pcm16ToWavBuffer(rawBuf, 24000, 1), mimeType: 'audio/wav' };
    } catch (err) {
        console.warn('AI TTS synthesis skipped:', err.message);
        return null;
    }
}

function buildFallbackCommentaryLine(payload = {}) {
    const type = String(payload.eventType || 'fast_king');
    const leader = String(payload.leaderName || payload.winnerName || 'המובילים').trim();
    const runnerUp = String(payload.prevLeaderName || payload.runnerUpName || 'המתחרים').trim();
    const sec = payload.elapsedSec ? `${payload.elapsedSec} שניות` : 'שבריר שנייה';
    const gap = Number(payload.gap || 0);
    const streak = Number(payload.streak || 0);

    if (type === 'upset') {
        return `מהפך ענק באולפן! ${leader} עקפו עכשיו את ${runnerUp} וכבשו את המקום הראשון!`;
    }
    if (type === 'streak' && streak >= 3) {
        return `${leader} על רצף אש של ${streak} תשובות נכונות — מי באולם עוצר אותם?!`;
    }
    if (type === 'close_race') {
        return `איזה קרב צמוד! רק ${gap > 0 ? gap : 'כמה'} נקודות מפרידות בין ${leader} ל-${runnerUp}!`;
    }
    if (type === 'roast') {
        return `${leader}, לא להירדם על הקליקר — כל האולם מחכה לקאמבק שלכם עכשיו!`;
    }
    return `שליפת בזק מטורפת של ${leader} תוך ${sec} בלבד — איזה חדות!`;
}

async function generateLiveCommentaryText(payload = {}) {
    const fallbackText = buildFallbackCommentaryLine(payload);
    if (!GEMINI_API_KEY || typeof fetch !== 'function') {
        return fallbackText;
    }

    const eventTitle = String(payload.eventTitle || 'ערב הטריוויה').trim();
    const contextSummary = JSON.stringify({
        eventTitle,
        eventType: payload.eventType || 'fast_king',
        winnerName: payload.winnerName || '',
        leaderName: payload.leaderName || '',
        prevLeaderName: payload.prevLeaderName || '',
        elapsedSec: payload.elapsedSec || '',
        streak: payload.streak || 0,
        gap: payload.gap || 0
    });

    const prompt =
        'אתה מנחה שעשועון טלוויזיה ישראלי שנון, מצחיק, מכבד ואנרגטי באירוע משפחתי או קהילתי. ' +
        'כתוב משפט אחד בלבד בעברית טבעית (עד 13 מילים, בלי אימוג׳ים ובלי כוכביות) שמגיב בשמחה על הרגע הבא ומזכיר את השמות המדויקים:\n' +
        contextSummary;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TEXT_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    try {
        const json = await fetchJsonWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.85,
                    maxOutputTokens: 70
                }
            })
        }, 5500);

        const rawText = json && json.candidates && json.candidates[0] &&
            json.candidates[0].content && json.candidates[0].content.parts &&
            json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;

        const cleaned = String(rawText || '')
            .replace(/[*_`#"״]/g, '')
            .replace(/\s+/g, ' ')
            .trim();

        return cleaned.length >= 8 && cleaned.length <= 140 ? cleaned : fallbackText;
    } catch (err) {
        return fallbackText;
    }
}

function buildNameDropTemplates(house, eventTitle = '') {
    const name = String((house && (house.shortName || house.name)) || `קבוצה ${house && house.id}`).trim();
    const titleHint = eventTitle ? ` ב${eventTitle}` : '';
    return {
        fast: {
            text: `איזו שליפת בזק של ${name} — ראשונים על הקליקר!`,
            style: 'Big celebratory smile, explosive game-show excitement!'
        },
        win: {
            text: `כל הכבוד ל${name}! נקודות ישר לקופה${titleHint}!`,
            style: 'Warm proud applause energy, joyful studio announcer!'
        },
        roast: {
            text: `${name}, לא להירדם על הקליקר — מחכים לקאמבק שלכם!`,
            style: 'Playful cheeky wink and friendly warm chuckle!'
        }
    };
}

async function precacheRoomHouseNames(room, housesList, eventTitle = '') {
    if (!room || !GEMINI_API_KEY || room.aiPrecacheInFlight) return;
    const list = Array.isArray(housesList) ? housesList : [];
    if (list.length === 0 || list.length > 20 || room.participantMode === 'individuals') return;

    room.aiPrecacheInFlight = true;
    let generatedCount = 0;

    try {
        for (let i = 0; i < list.length; i++) {
            const h = list[i];
            if (!h || !h.id) continue;
            const templates = buildNameDropTemplates(h, eventTitle);

            for (const variant of ['fast', 'win', 'roast']) {
                const clipKey = `name_h${Number(h.id)}_${variant}`;
                if (room.aiVoiceCache.has(clipKey)) continue;

                const spec = templates[variant];
                const audioRes = await synthesizeGeminiFenrirTts(spec.text, spec.style);
                if (audioRes && audioRes.buffer) {
                    storeRoomAiClip(room, clipKey, audioRes.buffer, audioRes.mimeType, spec.text);
                    generatedCount += 1;
                }
                await new Promise((r) => setTimeout(r, 350));
            }
        }

        broadcastToRoomRole(room, 'projector', {
            type: 'AI_NAMES_READY',
            roomCode: room.code,
            cachedClips: room.aiVoiceCache.size,
            newlyGenerated: generatedCount,
            availableKeys: Array.from(room.aiVoiceCache.keys())
        });
    } catch (err) {
        console.warn('AI precache background error:', err.message);
    } finally {
        room.aiPrecacheInFlight = false;
    }
}

function buildFallbackWizardGame(payload = {}) {
    const honoree = String(payload.honoreeName || 'כוכב הערב').trim();
    const title = String(payload.eventTitle || 'החגיגה הגדולה').trim();
    const subtitle = String(payload.eventSubtitle || 'המשפחה והחברים').trim();
    const houses = Array.isArray(payload.houses) && payload.houses.length >= 4
        ? payload.houses.map((h) => String(h.shortName || h.name || '').trim()).filter(Boolean)
        : ['שולחן המשפחה', 'שולחן החברים', 'האחים והאחיות', 'הדודים האלופים'];
    const anecdotes = String(payload.anecdotes || '')
        .split(/\r?\n/)
        .map((s) => s.replace(/^[-•*\d.\s]+/, '').trim())
        .filter(Boolean);

    const opt4 = [
        houses[0] || 'קבוצה 1',
        houses[1] || 'קבוצה 2',
        houses[2] || 'קבוצה 3',
        houses[3] || 'קבוצה 4'
    ];

    const quizStage1 = [
        {
            id: `wiz_s1_q1_${Date.now().toString().slice(-3)}`,
            tag: 'שאלת פתיחה • חימום באולם',
            question: `מה לדעת כולם המאפיין הכי בולט והכי אהוב אצל ${honoree}?`,
            options: ['הלב הענק והחיוך שמאיר את החדר', 'ההומור והצחוקים בכל מפגש', 'החריצות והנכונות תמיד לעזור', 'כל התשובות נכונות ובגדול!'],
            correct: '4',
            explanation: `אין ספק — אצל ${honoree} כל התשובות נכונות ובגדול! 🎉`,
            points: 15,
            isGolden: false,
            isPoll: false
        },
        {
            id: `wiz_s1_q2_${Date.now().toString().slice(-3)}`,
            tag: 'אנקדוטה מהאירוע',
            question: anecdotes[0]
                ? `נחשו על מי נאמר המשפט הבא: "${anecdotes[0]}"?`
                : `מי הקבוצה שכולם בטוחים שתגיע הכי מוכנה ותכבוש את ${title}?`,
            options: opt4,
            correct: '1',
            explanation: `בול למטרה! זיכרון בלתי נשכח של ${subtitle} 😄`,
            points: 15,
            isGolden: false,
            isPoll: false
        },
        {
            id: `wiz_s1_q3_${Date.now().toString().slice(-3)}`,
            tag: '⚡ שאלת זהב (×2)',
            question: anecdotes[1]
                ? `ועוד רגע קלאסי: "${anecdotes[1]}" — איזו קבוצה אחראית לסיפור הזה?`
                : `איזו קבוצה הכי ממהרת לתפוס את המקום הכי טוב ליד הקינוחים ב${title}?`,
            options: opt4,
            correct: '2',
            explanation: 'ניקוד כפול ×2 לכל מי שזיהה בזמן! ⚡🎉',
            points: 20,
            isGolden: true,
            isPoll: false
        },
        {
            id: `wiz_s1_q4_${Date.now().toString().slice(-3)}`,
            tag: '💖 סקר פרגון (+10 לכולם)',
            question: `איזו ברכה הכי חמה הייתם רוצים לאחל היום ל${honoree}?`,
            options: ['שמחה, נחת ובריאות איתנה תמיד!', 'הצלחה ענקית בכל דרך וכל פרויקט!', 'שנזכה לעוד המון חגיגות כאלו יחד!', 'אור, ברכה ושפע מכל הלב!'],
            correct: '1',
            explanation: 'כל הברכות מתקבלות באהבה — +10 נקודות מתנה לכל משתתף! 💖',
            points: 10,
            isGolden: false,
            isPoll: true
        }
    ];

    const situationsStage2 = [
        {
            id: `wiz_s2_q1_${Date.now().toString().slice(-3)}`,
            tag: 'סיטואציה #1 • ברגע האמת',
            question: `באמצע ${title} יש הפסקת חשמל של דקה אחת בכל האולם. מה ${honoree} עושה ראשון?`,
            options: [
                'מתחיל שירה שמחה שסוחפת את כל האולם תוך 5 שניות!',
                'מבקש מכולם להדליק פנסים ולהמשיך כאילו כלום לא קרה',
                'בודק מיד אם הקינוחים עדיין במקרר',
                'זורק בדיחה שגורמת לכולם לצחוק בחושך'
            ],
            correct: '1',
            explanation: `אין רגע דל עם ${honoree}! ✨`,
            points: 20,
            isGolden: false,
            isPoll: false
        },
        {
            id: `wiz_s2_q2_${Date.now().toString().slice(-3)}`,
            tag: 'סיטואציה #2 • ארגון השמחה',
            question: anecdotes[2]
                ? `בהשראת הסיפור "${anecdotes[2]}" — מה צפוי לקרות במפגש הבא של ${subtitle}?`
                : `כשצריך לארגן מפגש משותף של כל ${subtitle}, כמה זמן לוקח לקבוע תאריך?`,
            options: [
                'דקה אחת — כולם אומרים כן מיד!',
                '48 הודעות בקבוצה, 3 סקרים ובסוף חוזרים לתאריך הראשון!',
                'קובעים רק יום לפני ברגע האחרון',
                'נותנים ל-AI לבחור את התאריך'
            ],
            correct: '2',
            explanation: 'קלאסיקה של כל קבוצת וואטסאפ משפחתית! 😂📱',
            points: 20,
            isGolden: false,
            isPoll: false
        }
    ];

    const certificatesStage6 = [
        {
            id: `wiz_s6_q1_${Date.now().toString().slice(-3)}`,
            tag: '🎓 תעודת כבוד #1',
            title: `תעודת "כוכב הערב – ${honoree}"`,
            question: `מוענקת בגאווה ובאהבה רבה על השמחה, הלב הגדול והאור שמלווה את כולנו ב${title}!`,
            options: [honoree, opt4[0], opt4[1], opt4[2]],
            correct: '1',
            recipient: honoree,
            explanation: `מחיאות כפיים סוערות ל${honoree}! 🏆🎉`,
            points: 20,
            isGolden: true,
            isPoll: false
        },
        {
            id: `wiz_s6_q2_${Date.now().toString().slice(-3)}`,
            tag: '💖 תעודת הוקרה לכולם (+15 נק׳)',
            title: `תעודת "אחדות ושמחה – ${subtitle}"`,
            question: `מה הכוח הכי גדול של ${subtitle} שהופך כל אירוע שלנו לבלתי נשכח?`,
            options: ['האהבה והפרגון ההדדי', 'הצחוקים והאווירה החמה', 'העזרה והלב הפתוח בכל זמן', 'כל התשובות יחד!'],
            correct: '4',
            recipient: subtitle,
            explanation: '+15 נקודות מתנה לכל המשתתפים — תודה שבאתם לשמוח יחד! ❤️',
            points: 15,
            isGolden: false,
            isPoll: true
        }
    ];

    const wheelTasksStage7 = [
        {
            id: `wiz_s7_t1_${Date.now().toString().slice(-3)}`,
            tag: '🎤 ברכה בחרוזים',
            text: `להמציא תוך 15 שניות ברכה שמחה בת שתי שורות שמתחרזת עם השם "${honoree}"!`,
            points: 20
        },
        {
            id: `wiz_s7_t2_${Date.now().toString().slice(-3)}`,
            tag: '💖 מחמאה מהלב',
            text: `לומר בקול מול כולם זיכרון אחד יפה או תכונה מיוחדת שמעריכים אצל ${honoree}!`,
            points: 25
        },
        {
            id: `wiz_s7_t3_${Date.now().toString().slice(-3)}`,
            tag: '🎁 מתנת בונוס!',
            text: `מתנה מ${honoree}! מקבלים +15 נקודות בונוס חינם מיד!`,
            points: 15
        }
    ];

    return {
        quizStage1,
        situationsStage2,
        certificatesStage6,
        wheelTasksStage7
    };
}

async function generateGameWithGemini(payload = {}) {
    const fallback = buildFallbackWizardGame(payload);
    if (!GEMINI_API_KEY || typeof fetch !== 'function') {
        return { source: 'smart_template', data: fallback };
    }

    const reqSummary = JSON.stringify({
        eventPreset: payload.eventPreset || 'birthday_barmitzvah',
        eventTitle: payload.eventTitle || 'האירוע שלנו',
        eventSubtitle: payload.eventSubtitle || 'המשפחה והחברים',
        honoreeName: payload.honoreeName || 'בעל השמחה',
        anecdotes: String(payload.anecdotes || '').slice(0, 1200),
        teams: (Array.isArray(payload.houses) ? payload.houses : []).slice(0, 10).map((h) => h.shortName || h.name)
    });

    const fence = String.fromCharCode(96).repeat(3);
    const prompt = [
        'אתה כותב תוכן מקצועי למשחק קליקרים טלוויזיוני בעברית לאירוע משפחתי/קהילתי מכבד, שמח ונקי.',
        'החזר אך ורק JSON תקני (בלי Markdown ובלי תגיות קוד) במבנה המדויק:',
        '{"quizStage1":[{"id":"wiz_1","tag":"...","question":"...","options":["...","...","...","..."],"correct":"1","explanation":"...","points":15,"isGolden":false,"isPoll":false}],',
        '"situationsStage2":[...], "certificatesStage6":[{"id":"wiz_c1","tag":"🎓 תעודה","title":"...","question":"...","options":["...","...","...","..."],"correct":"1","recipient":"...","explanation":"...","points":15,"isGolden":false,"isPoll":false}],',
        '"wheelTasksStage7":[{"id":"wiz_w1","tag":"...","text":"...","points":20}]}',
        'צור 5 שאלות ל-quizStage1 (אחת מהן isGolden:true ואחת isPoll:true), 3 שאלות ל-situationsStage2, 3 תעודות ל-certificatesStage6 ו-4 משימות ל-wheelTasksStage7.',
        'נתוני האירוע:',
        reqSummary
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TEXT_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    try {
        const json = await fetchJsonWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.75,
                    responseMimeType: 'application/json'
                }
            })
        }, 16000);

        const rawText = json && json.candidates && json.candidates[0] &&
            json.candidates[0].content && json.candidates[0].content.parts &&
            json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;

        const stripStart = new RegExp(`^${fence}json\\s*`, 'i');
        const stripEnd = new RegExp(`${fence}\\s*$`, 'i');
        const cleaned = String(rawText || '').replace(stripStart, '').replace(stripEnd, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed && Array.isArray(parsed.quizStage1) && parsed.quizStage1.length > 0) {
            return {
                source: 'gemini_ai',
                data: {
                    quizStage1: parsed.quizStage1,
                    situationsStage2: Array.isArray(parsed.situationsStage2) ? parsed.situationsStage2 : fallback.situationsStage2,
                    certificatesStage6: Array.isArray(parsed.certificatesStage6) ? parsed.certificatesStage6 : fallback.certificatesStage6,
                    wheelTasksStage7: Array.isArray(parsed.wheelTasksStage7) ? parsed.wheelTasksStage7 : fallback.wheelTasksStage7
                }
            };
        }
    } catch (err) {
        console.warn('Gemini game wizard fallback used:', err.message);
    }

    return { source: 'smart_template', data: fallback };
}

// ============================================================================
// 4. נתיבי HTTP: /, /app, /studio, /portal, /health, /play, /register, /remote, Auth & Workspace API
// ============================================================================
app.get('/', (req, res) => {
    // תאימות 100% לאחור: אם יש ?room=XXXX פותח ישר את האולפן; אחרת מציג את דף הנחיתה!
    if (req.query && (req.query.room || req.query.roomCode)) {
        return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'landing.html'));
});

app.get('/app', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/app/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/studio', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/studio/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/portal', (req, res) => {
    // v6.0 Pro: ממשק אחד מאוחד – מפנה ישירות לתוך האולפן עם פאנל האזור האישי פתוח!
    // (גישה לפורטל הקלאסי נשמרת ב-/portal?classic=1)
    if (req.query && String(req.query.classic) === '1') {
        return res.sendFile(path.join(PUBLIC_DIR, 'portal.html'));
    }
    const qs = new URLSearchParams();
    qs.set('panel', 'account');
    if (req.query && req.query.room) qs.set('room', sanitizeRoomCode(req.query.room));
    return res.redirect(302, `/studio?${qs.toString()}`);
});

app.get('/landing', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'landing.html'));
});

app.get('/health', (req, res) => {
    res.json({
        ok: true,
        status: 'healthy',
        version: '6.0-pro',
        uptimeSec: Math.round(process.uptime()),
        activeRooms: activeRooms.size,
        persistMode: lastPersistMode,
        lastPersistAt,
        hasGeminiKey: Boolean(GEMINI_API_KEY),
        hasRedis: Boolean(UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN),
        hasGoogleAuth: Boolean(GOOGLE_CLIENT_ID),
        hasResendEmail: Boolean(RESEND_API_KEY),
        supportEmail: SUPPORT_EMAIL
    });
});

app.get('/play', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

app.get('/play/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'register.html'));
});

app.get('/register/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'register.html'));
});

app.get('/remote', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'remote.html'));
});

app.get('/remote/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'remote.html'));
});

// --- נתיבי התחברות לקוחות (Google Sign-In + OTP במייל) עם Bootstrap אוטומטי לאולפן ---
app.get('/api/auth/config', (req, res) => {
    res.json({
        ok: true,
        googleClientId: GOOGLE_CLIENT_ID,
        hasEmailOtp: true,
        hasResendEmail: Boolean(RESEND_API_KEY),
        supportEmail: SUPPORT_EMAIL
    });
});

app.get('/api/auth/me', (req, res) => {
    const user = getAuthUserFromRequest(req);
    if (!user) {
        return res.json({ ok: true, authenticated: false, user: null });
    }
    return res.json({ ok: true, authenticated: true, user });
});

app.post('/api/auth/google', async (req, res) => {
    try {
        const credential = String((req.body && req.body.credential) || '').trim();
        if (!credential) {
            return res.status(400).json({ ok: false, error: 'חסר אסימון Google לאימות' });
        }

        const tokenInfoUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
        const info = await fetchJsonWithTimeout(tokenInfoUrl, { method: 'GET' }, 8000);
        if (!info || !info.email || String(info.email_verified) === 'false') {
            return res.status(401).json({ ok: false, error: 'אימות חשבון Google נכשל' });
        }
        if (GOOGLE_CLIENT_ID && info.aud && String(info.aud) !== GOOGLE_CLIENT_ID) {
            return res.status(401).json({ ok: false, error: 'מזהה אפליקציית Google אינו תואם' });
        }

        const user = {
            email: String(info.email).trim().toLowerCase(),
            name: String(info.name || info.given_name || info.email.split('@')[0]).trim(),
            picture: String(info.picture || '').trim(),
            isAdmin: isAdminEmail(info.email)
        };
        const token = createSessionToken(user);
        const preferredRoom = (req.body && req.body.preferredRoomCode) || '';
        const workspace = bootstrapUserWorkspace(user, getRequestBaseUrl(req), preferredRoom);
        return res.json({ ok: true, token, user, workspace });
    } catch (err) {
        return res.status(401).json({ ok: false, error: 'לא ניתן לאמת את חשבון Google כרגע' });
    }
});

app.post('/api/auth/request-code', async (req, res) => {
    try {
        const email = String((req.body && req.body.email) || '').trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ ok: false, error: 'נא להזין כתובת מייל תקינה' });
        }

        const code = String(100000 + Math.floor(Math.random() * 900000));
        emailOtpStore.set(email, {
            code,
            expiresAt: Date.now() + 10 * 60 * 1000,
            attempts: 0
        });

        const mailRes = await sendOtpLoginEmail(email, code);
        return res.json({
            ok: true,
            emailSent: Boolean(mailRes.sent),
            message: mailRes.sent
                ? 'קוד כניסה בן 6 ספרות נשלח אליך למייל!'
                : 'שירות המייל בענן טרם חובר — השתמש בקוד הזמני המוצג לבדיקה:',
            devCode: !mailRes.sent ? code : undefined
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

app.post('/api/auth/verify-code', (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    const code = String((req.body && req.body.code) || '').trim();
    const rec = emailOtpStore.get(email);

    if (!rec || Date.now() > rec.expiresAt) {
        emailOtpStore.delete(email);
        return res.status(401).json({ ok: false, error: 'הקוד פג תוקף – בקש קוד חדש' });
    }
    rec.attempts += 1;
    if (rec.attempts > 6) {
        emailOtpStore.delete(email);
        return res.status(429).json({ ok: false, error: 'יותר מדי ניסיונות – בקש קוד חדש' });
    }
    if (rec.code !== code) {
        return res.status(401).json({ ok: false, error: 'קוד האימות שגוי – נסה שוב' });
    }

    emailOtpStore.delete(email);
    const user = {
        email,
        name: email.split('@')[0],
        picture: '',
        isAdmin: isAdminEmail(email)
    };
    const token = createSessionToken(user);
    const preferredRoom = (req.body && req.body.preferredRoomCode) || '';
    const workspace = bootstrapUserWorkspace(user, getRequestBaseUrl(req), preferredRoom);
    return res.json({ ok: true, token, user, workspace });
});

// --- v6.0 Pro Workspace API: כניסה ישירה לאולפן ופאנל אזור אישי ללא "חדרים" ---
function handleWorkspaceBootstrap(req, res) {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser) {
        return res.status(401).json({
            ok: false,
            requiresAuth: true,
            googleClientId: GOOGLE_CLIENT_ID,
            supportEmail: SUPPORT_EMAIL
        });
    }

    const preferredRoom = (req.body && req.body.roomCode) || (req.query && req.query.room) || '';
    const workspace = bootstrapUserWorkspace(authUser, getRequestBaseUrl(req), preferredRoom);
    return res.json({
        ok: true,
        user: authUser,
        ...workspace
    });
}

app.get('/api/workspace/bootstrap', handleWorkspaceBootstrap);
app.post('/api/workspace/bootstrap', handleWorkspaceBootstrap);

app.post('/api/workspace/new-event', async (req, res) => {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser) {
        return res.status(401).json({ ok: false, requiresAuth: true, error: 'יש להתחבר כדי ליצור אירוע חדש' });
    }

    try {
        const body = req.body || {};
        const hostTitle = String(body.hostTitle || `אירוע חדש`).trim().slice(0, 60) || 'האירוע שלי';
        const eventPreset = String(body.eventPreset || 'birthday_barmitzvah').trim().slice(0, 32);
        const honoreeName = String(body.honoreeName || '').trim().slice(0, 40);
        const participantMode = body.participantMode === 'individuals' ? 'individuals' : 'teams';
        const planInfo = PLAN_CATALOG[body.plan] || PLAN_CATALOG.studio_499;
        const isAutoPaid = Boolean(authUser.isAdmin);

        const room = createRoomSession(generateUniqueRoomCode(), {
            hostTitle,
            eventPreset,
            honoreeName,
            participantMode,
            ownerEmail: authUser.email,
            plan: planInfo.id,
            paid: isAutoPaid,
            previewOnly: !isAutoPaid
        });

        scheduleRoomsPersist();
        const baseUrl = getRequestBaseUrl(req);
        const eventPayload = buildEventResponsePayload(room, baseUrl);
        const { allVisible } = listEventsForUser(authUser, baseUrl);

        sendWelcomeEventEmail(authUser.email, eventPayload).catch(() => {});

        return res.json({
            ok: true,
            event: eventPayload,
            events: allVisible
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

app.post('/api/workspace/event/:roomCode/update', (req, res) => {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser) {
        return res.status(401).json({ ok: false, requiresAuth: true, error: 'נדרשת התחברות' });
    }

    const room = getRoom(req.params.roomCode);
    if (!room) {
        return res.status(404).json({ ok: false, error: 'האירוע לא נמצא' });
    }

    const isOwner = room.ownerEmail && room.ownerEmail.toLowerCase() === authUser.email.toLowerCase();
    if (!isOwner && !authUser.isAdmin) {
        return res.status(403).json({ ok: false, error: 'אין הרשאה לערוך אירוע זה' });
    }

    const body = req.body || {};
    if (typeof body.hostTitle === 'string' && body.hostTitle.trim()) {
        room.hostTitle = body.hostTitle.trim().slice(0, 60);
    }
    if (typeof body.eventPreset === 'string' && body.eventPreset.trim()) {
        room.eventPreset = body.eventPreset.trim().slice(0, 32);
    }
    if (typeof body.honoreeName === 'string') {
        room.honoreeName = body.honoreeName.trim().slice(0, 40);
    }
    if (body.participantMode === 'individuals' || body.participantMode === 'teams') {
        room.participantMode = body.participantMode;
        room.gameState.participantMode = body.participantMode;
    }

    room.lastActivityAt = Date.now();
    scheduleRoomsPersist();
    broadcastPlayerSync(room);
    broadcastLobbyUpdate(room);

    const baseUrl = getRequestBaseUrl(req);
    return res.json({
        ok: true,
        event: buildEventResponsePayload(room, baseUrl),
        events: listEventsForUser(authUser, baseUrl).allVisible
    });
});

// --- ניהול חדרים והרשמה עצמית ---
app.post('/api/rooms', (req, res) => {
    try {
        const body = req.body || {};
        const requestedCode = sanitizeRoomCode(body.roomCode);
        const room = requestedCode && !activeRooms.has(requestedCode)
            ? createRoomSession(requestedCode, body)
            : createRoomSession(generateUniqueRoomCode(), body);

        scheduleRoomsPersist();
        const baseUrl = getRequestBaseUrl(req);
        res.json({
            ok: true,
            roomCode: room.code,
            hostTitle: room.hostTitle,
            participantMode: room.participantMode,
            previewOnly: room.previewOnly,
            pin: room.gameState.pin,
            plan: room.plan,
            studioUrl: `${baseUrl}/studio?room=${encodeURIComponent(room.code)}`,
            playUrl: `${baseUrl}/play/${encodeURIComponent(room.code)}?pin=${encodeURIComponent(room.gameState.pin)}`,
            registerUrl: `${baseUrl}/register/${encodeURIComponent(room.code)}`,
            remoteUrl: `${baseUrl}/remote/${encodeURIComponent(room.code)}?pin=${encodeURIComponent(room.gameState.pin)}`,
            projectorUrl: `${baseUrl}/?room=${encodeURIComponent(room.code)}`,
            yemotDedicatedUrl: `${baseUrl}/yemot?room=${encodeURIComponent(room.code)}`
        });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

app.get('/api/rooms/:roomCode/public-info', (req, res) => {
    const room = getRoom(req.params.roomCode);
    if (!room) {
        return res.status(404).json({ ok: false, error: 'חדר המשחק לא נמצא – בדקו את הקישור מול המארח' });
    }
    return res.json({
        ok: true,
        roomCode: room.code,
        hostTitle: room.hostTitle,
        eventPreset: room.eventPreset,
        participantMode: room.participantMode || 'teams',
        previewOnly: Boolean(room.previewOnly),
        maxPlayers: MAX_PLAYERS,
        totalParticipants: room.gameState.houses.length,
        phoneNumber: room.gameState.phoneNumber,
        phoneExt: room.gameState.phoneExt,
        houses: room.gameState.houses.map((h) => ({
            id: h.id,
            name: h.name,
            shortName: h.shortName,
            icon: h.icon,
            color: h.color,
            phonesCount: Array.isArray(h.phones) ? h.phones.length : 0
        }))
    });
});

app.post('/api/rooms/:roomCode/register-phone', (req, res) => {
    try {
        const room = getRoom(req.params.roomCode);
        if (!room) {
            return res.status(404).json({ ok: false, error: 'חדר המשחק לא נמצא' });
        }

        const body = req.body || {};
        let house = body.houseId ? getHouseById(room, Number(body.houseId)) : null;

        if (!house && room.participantMode === 'individuals') {
            const playerName = String(body.playerName || body.name || '').trim();
            if (!playerName) {
                return res.status(400).json({ ok: false, error: 'נא להזין את שמכם הפרטי כדי להירשם למשחק' });
            }
            house = ensureIndividualPlayer(room, { playerName });
            if (!house) {
                return res.status(400).json({ ok: false, error: `החדר הגיע לתקרה של ${MAX_PLAYERS} משתתפים` });
            }
        }

        if (!house) {
            return res.status(400).json({ ok: false, error: 'נא לבחור קבוצה / משפחה תקינה מהרשימה' });
        }

        const rawPhones = [];
        if (Array.isArray(body.phones)) {
            rawPhones.push(...body.phones);
        } else {
            if (body.phone1) rawPhones.push(body.phone1);
            if (body.phone2) rawPhones.push(body.phone2);
            if (body.phone) rawPhones.push(body.phone);
        }

        const addedPhones = [];
        rawPhones.slice(0, 3).forEach((rawP) => {
            const clean = normalizePhone(rawP);
            if (clean !== 'unknown' && clean.length >= 7 && mapSinglePhoneInState(room, clean, house.id)) {
                addedPhones.push(clean);
            }
        });

        if (addedPhones.length === 0) {
            return res.status(400).json({ ok: false, error: 'נא להזין לפחות מספר טלפון אחד תקין (למשל 0521234567)' });
        }

        broadcastLobbyUpdate(room);
        scheduleRoomsPersist();

        return res.json({
            ok: true,
            roomCode: room.code,
            participantMode: room.participantMode || 'teams',
            houseId: house.id,
            houseName: house.name,
            addedCount: addedPhones.length,
            phoneNumber: room.gameState.phoneNumber,
            phoneExt: room.gameState.phoneExt
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

// --- אשף AI ליצירת משחק ב-60 שניות ---
app.post('/api/ai/generate-game', async (req, res) => {
    try {
        const result = await generateGameWithGemini(req.body || {});
        return res.json({
            ok: true,
            source: result.source,
            hasGeminiKey: Boolean(GEMINI_API_KEY),
            game: result.data
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

function buildEventResponsePayload(room, baseUrl) {
    const counts = getRoomConnectionCounts(room);
    return {
        roomCode: room.code,
        hostTitle: room.hostTitle,
        eventPreset: room.eventPreset,
        honoreeName: room.honoreeName,
        participantMode: room.participantMode || 'teams',
        pin: room.gameState.pin,
        phoneNumber: room.gameState.phoneNumber,
        phoneExt: room.gameState.phoneExt,
        plan: PLAN_CATALOG[room.plan] || PLAN_CATALOG.studio_499,
        paid: Boolean(room.paid),
        previewOnly: Boolean(room.previewOnly),
        ownerEmail: room.ownerEmail || '',
        mappedPhones: room.gameState.phoneToHouseId.size,
        totalParticipants: room.gameState.houses.length,
        connectedNow: counts.projectors + counts.players + counts.activePhones,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
        studioUrl: `${baseUrl}/studio?room=${encodeURIComponent(room.code)}`,
        projectorUrl: `${baseUrl}/?room=${encodeURIComponent(room.code)}`,
        playUrl: `${baseUrl}/play/${encodeURIComponent(room.code)}?pin=${encodeURIComponent(room.gameState.pin)}`,
        registerUrl: `${baseUrl}/register/${encodeURIComponent(room.code)}`,
        remoteUrl: `${baseUrl}/remote/${encodeURIComponent(room.code)}?pin=${encodeURIComponent(room.gameState.pin)}`,
        yemotDedicatedUrl: `${baseUrl}/yemot?room=${encodeURIComponent(room.code)}`
    };
}

// --- פורטל לקוחות קלאסי (שמור לתאימות לאחור) + שחרור למנהל + Webhook סליקה ---
app.post('/api/portal/create-event', async (req, res) => {
    try {
        const authUser = getAuthUserFromRequest(req);
        const body = req.body || {};
        const planInfo = PLAN_CATALOG[body.plan] || PLAN_CATALOG.studio_499;
        const ownerEmail = (authUser && authUser.email)
            ? authUser.email
            : String(body.ownerEmail || '').trim().toLowerCase();
        const isAutoPaid = Boolean(authUser && authUser.isAdmin);
        const requestedCode = sanitizeRoomCode(body.roomCode);

        const roomOpts = {
            ...body,
            ownerEmail,
            plan: planInfo.id,
            participantMode: body.participantMode === 'individuals' ? 'individuals' : 'teams',
            paid: isAutoPaid,
            previewOnly: !isAutoPaid
        };

        const room = requestedCode && !activeRooms.has(requestedCode)
            ? createRoomSession(requestedCode, roomOpts)
            : createRoomSession(generateUniqueRoomCode(), roomOpts);

        scheduleRoomsPersist();
        const baseUrl = getRequestBaseUrl(req);
        const eventPayload = buildEventResponsePayload(room, baseUrl);

        let emailSent = false;
        if (ownerEmail) {
            const mailRes = await sendWelcomeEventEmail(ownerEmail, eventPayload);
            emailSent = Boolean(mailRes && mailRes.sent);
        }

        return res.json({
            ok: true,
            emailSent,
            event: eventPayload
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

app.get('/api/portal/events', (req, res) => {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser) {
        return res.json({
            ok: true,
            requiresAuth: true,
            plans: PLAN_CATALOG,
            events: []
        });
    }

    const baseUrl = getRequestBaseUrl(req);
    const { allVisible } = listEventsForUser(authUser, baseUrl);
    return res.json({
        ok: true,
        requiresAuth: false,
        isAdmin: Boolean(authUser.isAdmin),
        plans: PLAN_CATALOG,
        events: allVisible
    });
});

app.post('/api/portal/events/:roomCode/unlock', async (req, res) => {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser || !authUser.isAdmin) {
        return res.status(403).json({ ok: false, error: 'נדרשת הרשאת מנהל לפתיחת אירוע ידנית' });
    }
    const room = getRoom(req.params.roomCode);
    if (!room) {
        return res.status(404).json({ ok: false, error: 'חדר המשחק לא נמצא' });
    }

    room.paid = true;
    room.previewOnly = false;
    scheduleRoomsPersist();

    const baseUrl = getRequestBaseUrl(req);
    const eventPayload = buildEventResponsePayload(room, baseUrl);
    broadcastLobbyUpdate(room);

    let emailSent = false;
    if (room.ownerEmail) {
        const mailRes = await sendWelcomeEventEmail(room.ownerEmail, eventPayload);
        emailSent = Boolean(mailRes && mailRes.sent);
    }

    return res.json({ ok: true, emailSent, event: eventPayload });
});

app.post('/api/billing/webhook', async (req, res) => {
    try {
        if (BILLING_WEBHOOK_SECRET) {
            const incomingSecret = String(req.headers['x-webhook-secret'] || (req.body && req.body.secret) || '').trim();
            if (incomingSecret !== BILLING_WEBHOOK_SECRET) {
                return res.status(403).json({ ok: false, error: 'Invalid webhook secret' });
            }
        }

        const body = req.body || {};
        const amount = Number(body.amount || body.sum || 499);
        const resolvedPlan = body.plan && PLAN_CATALOG[body.plan]
            ? PLAN_CATALOG[body.plan]
            : (amount >= 1500 ? PLAN_CATALOG.pro_1690 : amount >= 400 ? PLAN_CATALOG.studio_499 : PLAN_CATALOG.web_249);

        const existingRoom = body.roomCode ? getRoom(body.roomCode) : null;
        let room = existingRoom;

        if (room) {
            room.paid = true;
            room.previewOnly = false;
            room.plan = resolvedPlan.id;
            if (body.email || body.customerEmail) {
                room.ownerEmail = String(body.email || body.customerEmail).trim().toLowerCase();
            }
        } else {
            room = createRoomSession(generateUniqueRoomCode(), {
                hostTitle: String(body.hostTitle || body.customerName || 'אירוע חדש משולם').trim(),
                eventPreset: body.eventPreset || 'birthday_barmitzvah',
                honoreeName: body.honoreeName || '',
                participantMode: body.participantMode === 'individuals' ? 'individuals' : 'teams',
                ownerEmail: body.email || body.customerEmail || '',
                plan: resolvedPlan.id,
                paid: true,
                previewOnly: false
            });
        }

        scheduleRoomsPersist();
        const baseUrl = getRequestBaseUrl(req);
        const eventPayload = buildEventResponsePayload(room, baseUrl);
        broadcastLobbyUpdate(room);

        let emailSent = false;
        if (room.ownerEmail) {
            const mailRes = await sendWelcomeEventEmail(room.ownerEmail, eventPayload);
            emailSent = Boolean(mailRes && mailRes.sent);
        }

        return res.json({
            ok: true,
            activated: true,
            emailSent,
            ...eventPayload
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

app.get('/api/rooms', (req, res) => {
    const rooms = [];
    activeRooms.forEach((room) => {
        const counts = getRoomConnectionCounts(room);
        const lobby = buildLobbySnapshot(room);
        rooms.push({
            roomCode: room.code,
            hostTitle: room.hostTitle,
            participantMode: room.participantMode || 'teams',
            connectedHouses: lobby.connectedCount,
            totalHouses: lobby.totalHouses,
            projectors: counts.projectors,
            players: counts.players,
            activePhones: counts.activePhones,
            mappedPhones: room.gameState.phoneToHouseId.size,
            roundActive: room.currentRound.active,
            showPaused: room.gameState.showPaused
        });
    });
    res.json({ ok: true, totalRooms: rooms.length, rooms });
});

app.get('/api/rooms/:roomCode/lobby', (req, res) => {
    const room = getRoom(req.params.roomCode);
    if (!room) {
        return res.status(404).json({ ok: false, error: 'Room not found' });
    }
    return res.json({ ok: true, lobby: buildLobbySnapshot(room) });
});

app.get('/api/audio-list', (req, res) => {
    const bgmList = listMp3Files(AUDIO_BGM_DIR, '/audio/bgm');
    const hostList = listMp3Files(AUDIO_HOST_DIR, '/audio/host');
    const housesList = listMp3Files(AUDIO_HOUSES_DIR, '/audio/houses');
    const rootSongs = listMp3Files(PUBLIC_DIR, '');

    res.json({
        ok: true,
        bgm: [...bgmList, ...rootSongs],
        hostCount: hostList.length,
        host: hostList.map((f) => f.name),
        housesCount: housesList.length,
        houses: housesList.map((f) => f.name)
    });
});

app.get('/api/lobby', (req, res) => {
    const room = getOrCreateRoom(req.query.room || DEFAULT_ROOM_CODE);
    res.json({
        ok: true,
        lobby: buildLobbySnapshot(room)
    });
});

// --- נקודות קצה למנוע השדרן ההיברידי ---
app.get('/api/ai/status', (req, res) => {
    const room = getOrCreateRoom(req.query.room || DEFAULT_ROOM_CODE);
    res.json({
        ok: true,
        roomCode: room.code,
        hasGeminiKey: Boolean(GEMINI_API_KEY),
        voiceName: GEMINI_VOICE_NAME,
        cachedClipsCount: room.aiVoiceCache.size,
        precacheInFlight: Boolean(room.aiPrecacheInFlight),
        availableKeys: Array.from(room.aiVoiceCache.keys())
    });
});

app.get('/api/ai/audio/:roomCode/:clipKey', (req, res) => {
    const room = getRoom(req.params.roomCode);
    const clipKey = sanitizeAiClipKey(req.params.clipKey);
    if (!room || !clipKey || !room.aiVoiceCache.has(clipKey)) {
        return res.status(404).json({ ok: false, error: 'AI audio clip not found' });
    }
    const item = room.aiVoiceCache.get(clipKey);
    res.set('Content-Type', item.mimeType || 'audio/wav');
    res.set('Cache-Control', 'public, max-age=3600');
    return res.send(item.buffer);
});

app.post('/api/ai/precache-names', (req, res) => {
    const body = req.body || {};
    const room = getOrCreateRoom(body.roomCode || DEFAULT_ROOM_CODE);
    const houses = Array.isArray(body.houses) && body.houses.length ? body.houses : room.gameState.houses;
    const eventTitle = String(body.eventTitle || '').trim();

    if (!GEMINI_API_KEY) {
        return res.json({
            ok: true,
            mode: 'text_only',
            hasGeminiKey: false,
            roomCode: room.code,
            cachedClipsCount: room.aiVoiceCache.size
        });
    }

    if (!room.aiPrecacheInFlight) {
        precacheRoomHouseNames(room, houses, eventTitle);
    }

    return res.json({
        ok: true,
        mode: 'precaching',
        hasGeminiKey: true,
        roomCode: room.code,
        cachedClipsCount: room.aiVoiceCache.size,
        availableKeys: Array.from(room.aiVoiceCache.keys())
    });
});

app.post('/api/ai/live-commentary', async (req, res) => {
    try {
        const body = req.body || {};
        const room = getOrCreateRoom(body.roomCode || DEFAULT_ROOM_CODE);
        const text = await generateLiveCommentaryText(body);

        let audioUrl = '';
        if (GEMINI_API_KEY && body.withVoice !== false) {
            const styleHint = body.eventType === 'upset'
                ? 'Dramatic prime-time surprise and huge energy!'
                : body.eventType === 'roast'
                    ? 'Playful cheeky smile and lighthearted chuckle!'
                    : 'Vibrant upbeat excitement celebrating the winning team!';
            const audioRes = await synthesizeGeminiFenrirTts(text, styleHint);
            if (audioRes && audioRes.buffer) {
                const clipKey = `live_${Date.now().toString(36)}`;
                audioUrl = storeRoomAiClip(room, clipKey, audioRes.buffer, audioRes.mimeType, text) || '';
            }
        }

        return res.json({
            ok: true,
            roomCode: room.code,
            text,
            audioUrl,
            hasVoice: Boolean(audioUrl),
            hasGeminiKey: Boolean(GEMINI_API_KEY)
        });
    } catch (err) {
        return res.json({
            ok: true,
            text: buildFallbackCommentaryLine(req.body || {}),
            audioUrl: '',
            hasVoice: false
        });
    }
});

app.get('/status', (req, res) => {
    const requestedRoom = sanitizeRoomCode(req.query.room);
    const focusRoom = (requestedRoom && getRoom(requestedRoom)) || getOrCreateRoom(DEFAULT_ROOM_CODE);
    const counts = getRoomConnectionCounts(focusRoom);
    const onlinePlayers = getOnlinePlayersSummary(focusRoom);
    const bgmCount = listMp3Files(AUDIO_BGM_DIR, '/audio/bgm').length;
    const hostCount = listMp3Files(AUDIO_HOST_DIR, '/audio/host').length;
    const housesCount = listMp3Files(AUDIO_HOUSES_DIR, '/audio/houses').length;
    const lobby = buildLobbySnapshot(focusRoom);
    const mappedCount = focusRoom.gameState.phoneToHouseId.size;

    const roomRows = Array.from(activeRooms.values()).map((r) => {
        const c = getRoomConnectionCounts(r);
        const l = buildLobbySnapshot(r);
        const isCurrent = r.code === focusRoom.code;
        return `
            <tr style="border-bottom: 1px solid #1e293b; ${isCurrent ? 'background: rgba(251,191,36,0.12);' : ''}">
                <td style="padding: 6px 8px; font-weight: bold;"><a href="/status?room=${encodeURIComponent(r.code)}" style="color:#fde047;">#${r.code}</a></td>
                <td style="padding: 6px 8px;">${r.hostTitle}</td>
                <td style="padding: 6px 8px;">${l.connectedCount}/${l.totalHouses} (${r.participantMode === 'individuals' ? 'יחידים' : 'קבוצות'})</td>
                <td style="padding: 6px 8px;">🖥️ ${c.projectors} • 📱 ${c.players} • ☎️ ${c.activePhones}</td>
                <td style="padding: 6px 8px;">${r.gameState.showPaused ? 'מושהה ⏸️' : r.currentRound.active ? 'פתוח ✅' : 'המתנה ⏳'}</td>
            </tr>
        `;
    }).join('');

    const diagRows = focusRoom.recentYemotEvents.length > 0
        ? focusRoom.recentYemotEvents.map((ev) => `
            <tr style="border-bottom: 1px solid #1e293b;">
                <td style="padding: 6px 8px;">${ev.time}</td>
                <td style="padding: 6px 8px; direction: ltr;">${ev.phone}</td>
                <td style="padding: 6px 8px;">${ev.houseName}</td>
                <td style="padding: 6px 8px;">${ev.action}</td>
                <td style="padding: 6px 8px; color: #34d399; font-weight: bold;">${ev.result}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="5" style="padding: 10px; color: #94a3b8;">טרם נקלטו אירועים מימות המשיח בחדר זה</td></tr>';

    res.send(`
        <html dir="rtl" lang="he">
        <head><meta charset="utf-8"><title>סטטוס שרת v6.0 Pro - אור האירוע</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 30px; background: #030611; color: #fef08a; line-height: 1.8;">
            <h1>🎙️ שרת "אור האירוע" (v6.0 Pro) פעיל בענן!</h1>
            <div style="max-width: 780px; margin: 18px auto; padding: 20px; border-radius: 18px; background: #0d162d; border: 1px solid #fbbf24; color: #f8fafc;">
                <p style="font-size: 16px; margin: 6px 0;">
                    🏷️ אירוע מוצג: <strong>#${focusRoom.code} (${focusRoom.hostTitle})</strong> • סה״כ אירועים פעילים: <strong>${activeRooms.size}</strong><br>
                    ☎️ מספר המשחק (ימות המשיח): <strong>${focusRoom.gameState.phoneNumber} (שלוחה ${focusRoom.gameState.phoneExt})</strong><br>
                    👥 מחוברים בלובי: <strong>${lobby.connectedCount} / ${lobby.totalHouses}</strong> (טלפונים על הקו: ${counts.activePhones} | ממופים: ${mappedCount})<br>
                    🖥️ מסכי מקרן: <strong>${counts.projectors}</strong> • 📱 שלטי סמארטפון/חו״ל (/play): <strong>${counts.players}</strong>
                    ${onlinePlayers.length ? `(${onlinePlayers.slice(0, 8).map((p) => p.houseName).join(', ')})` : ''}<br>
                    🎙️ קבצי מנחה: <strong>${hostCount}</strong> • 🗣️ קולות בתים: <strong>${housesCount}</strong> • 🎵 שירי רקע: <strong>${bgmCount}</strong> • 🔑 PIN: <strong>${focusRoom.gameState.pin}</strong><br>
                    🔐 Google Auth: <strong>${GOOGLE_CLIENT_ID ? 'מחובר ✅' : 'קוד למייל פעיל'}</strong> • 📧 Resend Email: <strong>${RESEND_API_KEY ? 'מחובר ✅' : 'מוכן לחיבור'}</strong><br>
                    🤖 שדרן AI היברידי: <strong>${GEMINI_API_KEY ? `פעיל (${GEMINI_VOICE_NAME}) ✅` : 'מצב טקסט'}</strong> • 💾 גיבוי: <strong>${lastPersistMode}</strong>
                </p>
            </div>

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #0a1224; border: 1px solid #334155; color: #e2e8f0; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #fbbf24;">🏢 אירועים פעילים ומבודדים כעת (${activeRooms.size})</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #334155; color: #fde047;">
                            <th style="padding: 6px 8px; text-align: right;">מזהה</th>
                            <th style="padding: 6px 8px; text-align: right;">שם אירוע</th>
                            <th style="padding: 6px 8px; text-align: right;">משתתפים</th>
                            <th style="padding: 6px 8px; text-align: right;">חיבורים</th>
                            <th style="padding: 6px 8px; text-align: right;">סטטוס</th>
                        </tr>
                    </thead>
                    <tbody>${roomRows}</tbody>
                </table>
            </div>

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #0a1224; border: 1px solid #334155; color: #e2e8f0; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #38bdf8;">📡 יומן אבחון חי (#${focusRoom.code}) – 8 אירועים אחרונים מימות המשיח</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #334155; color: #fde047;">
                            <th style="padding: 6px 8px; text-align: right;">שעה</th>
                            <th style="padding: 6px 8px; text-align: right;">טלפון</th>
                            <th style="padding: 6px 8px; text-align: right;">משתתף</th>
                            <th style="padding: 6px 8px; text-align: right;">פעולה</th>
                            <th style="padding: 6px 8px; text-align: right;">תוצאה</th>
                        </tr>
                    </thead>
                    <tbody>${diagRows}</tbody>
                </table>
            </div>

            <p style="color: #cbd5e1; font-size: 15px;">
                <a href="/" style="color:#fbbf24; font-weight:bold;">🌐 דף נחיתה</a> &nbsp;•&nbsp;
                <a href="/studio?room=${encodeURIComponent(focusRoom.code)}" style="color:#fde047; font-weight:bold;">📺 למסך האולפן</a> &nbsp;•&nbsp;
                <a href="/play/${encodeURIComponent(focusRoom.code)}" style="color:#34d399; font-weight:bold;">📱 שלט /play</a> &nbsp;•&nbsp;
                <a href="/portal?classic=1" style="color:#f472b6; font-weight:bold;">🏢 פורטל קלאסי</a> &nbsp;•&nbsp;
                <a href="/health" style="color:#a7f3d0; font-weight:bold;">💚 /health</a>
            </p>
        </body>
        </html>
    `);
});

// ============================================================================
// 5. נקודת הקצה של ימות המשיח (type=api) – Multi-Room + יחידים עד 250 + 0 יחידות!
// ============================================================================
function findActiveCallRoom(callId) {
    for (const room of activeRooms.values()) {
        if (room.activeYemotCalls.has(callId)) {
            return room;
        }
    }
    return null;
}

app.all('/yemot', (req, res) => {
    try {
        const params = { ...req.query, ...req.body };
        const callId = String(params.ApiCallId || `call_${Date.now()}`);
        const phone = normalizePhone(params.ApiPhone);
        const now = Date.now();
        const isMultiMode = String(params.multi || '') === '1' || YEMOT_MULTI_ROOM_ENV;
        const explicitRoomCode = sanitizeRoomCode(params.room || params.roomCode);

        // 1. טיפול בניתוק שיחה מימות המשיח (hangup=yes)
        if (String(params.hangup || '').toLowerCase() === 'yes') {
            const roomFromCall = findActiveCallRoom(callId)
                || (explicitRoomCode && getRoom(explicitRoomCode))
                || getRememberedRoomForPhone(phone)
                || getRoom(DEFAULT_ROOM_CODE);

            if (roomFromCall) {
                const existing = roomFromCall.activeYemotCalls.get(callId);
                const targetPhone = (existing && existing.phone) || phone;
                const hIdHangup = resolveHouseIdFromPhone(roomFromCall, targetPhone);
                const houseHangup = hIdHangup ? getHouseById(roomFromCall, hIdHangup) : null;
                roomFromCall.activeYemotCalls.delete(callId);
                if (markPhoneCallEnded(roomFromCall, targetPhone, callId)) {
                    broadcastLobbyUpdate(roomFromCall);
                }
                recordYemotDiagEvent(roomFromCall, {
                    phone: targetPhone,
                    houseName: houseHangup ? houseHangup.shortName : 'לא ממופה',
                    action: 'ניתוק שיחה',
                    result: 'התנתק מהקו'
                });
            }
            res.type('text/plain; charset=utf-8');
            return res.send('ok');
        }

        // 2. איתור החדר המתאים לשיחה
        let room = findActiveCallRoom(callId);

        if (!room && explicitRoomCode) {
            room = getOrCreateRoom(explicitRoomCode);
        }

        if (!room && params.rc && String(params.rc).toLowerCase() !== 'none') {
            const enteredCode = sanitizeRoomCode(params.rc);
            const foundByCode = getRoom(enteredCode);
            if (foundByCode) {
                room = foundByCode;
                rememberPhoneRoom(phone, room.code);
            } else {
                res.type('text/plain; charset=utf-8');
                return res.send(`read=${YEMOT_INVALID_ROOM_PROMPT}=rc,no,4,4,15,No,,,,,1,Ok,none`);
            }
        }

        if (!room) {
            room = getRememberedRoomForPhone(phone);
        }

        if (!room) {
            if (isMultiMode) {
                res.type('text/plain; charset=utf-8');
                return res.send(`read=${YEMOT_ROOM_PROMPT}=rc,no,4,4,20,No,,,,,1,Ok,none`);
            }
            room = getOrCreateRoom(DEFAULT_ROOM_CODE);
        }

        rememberPhoneRoom(phone, room.code);

        // 3. זיהוי דינמי של המפתח הגבוה ביותר שהגיע מהשיחה (k1, k2, ... kN)
        let maxPresentK = 0;
        for (const key of Object.keys(params)) {
            const match = /^k(\d+)$/.exec(key);
            if (match) {
                const num = parseInt(match[1], 10);
                if (num > maxPresentK) maxPresentK = num;
            }
        }

        let callInfo = room.activeYemotCalls.get(callId);
        const isFirstHit = !callInfo;
        if (!callInfo) {
            callInfo = {
                phone,
                lastHandledK: Math.max(0, maxPresentK - 1),
                connectedAt: now,
                lastSeenAt: now
            };
            room.activeYemotCalls.set(callId, callInfo);
        } else {
            callInfo.lastSeenAt = now;
            if (phone && phone !== 'unknown') {
                callInfo.phone = phone;
            }
        }

        let resolvedHouseId = resolveHouseIdFromPhone(room, callInfo.phone);
        if (!resolvedHouseId && room.participantMode === 'individuals' && callInfo.phone !== 'unknown') {
            const autoPlayer = ensureIndividualPlayer(room, { phone: callInfo.phone });
            if (autoPlayer) {
                resolvedHouseId = autoPlayer.id;
            }
        }
        const resolvedHouse = resolvedHouseId ? getHouseById(room, resolvedHouseId) : null;
        const houseName = resolvedHouse ? resolvedHouse.shortName : 'לא ממופה';

        const presenceChanged = markPhoneConnected(room, callInfo.phone, callId);
        if (presenceChanged) {
            broadcastLobbyUpdate(room);
        }

        // 4. קליטת הקשה חדשה (kN)
        if (maxPresentK > callInfo.lastHandledK) {
            const rawVal = String(params[`k${maxPresentK}`] || '').trim();
            callInfo.lastHandledK = maxPresentK;
            const nextK = maxPresentK + 1;

            if (rawVal && rawVal.toLowerCase() !== 'none') {
                const voteResult = registerIncomingVote(room, {
                    phone: callInfo.phone,
                    houseId: resolvedHouseId || null,
                    answer: rawVal,
                    source: 'yemot'
                });
                const resultLabel = voteResult.accepted
                    ? 'נקלט ✅'
                    : voteResult.reason === 'duplicate'
                        ? 'כפול (ננעל) 🔒'
                        : voteResult.reason === 'round_closed'
                            ? 'סיבוב סגור ⏳'
                            : voteResult.reason === 'paused'
                                ? 'מושהה ⏸️'
                                : 'ספרה לא תקינה';

                recordYemotDiagEvent(room, {
                    phone: callInfo.phone,
                    houseName,
                    action: `הקשה ${rawVal} (k${maxPresentK})`,
                    result: resultLabel
                });
            }

            res.type('text/plain; charset=utf-8');
            return res.send(`read=m-1006=k${nextK},no,1,1,45,No,,,,,1,Ok,none`);
        }

        if (isFirstHit) {
            recordYemotDiagEvent(room, {
                phone: callInfo.phone,
                houseName,
                action: `התחבר לחדר #${room.code}`,
                result: resolvedHouse ? 'מזוהה על הקו ✅' : 'ממתין לשיוך ⚠️'
            });
        }

        const nextExpectedK = Math.max(1, callInfo.lastHandledK + 1);
        res.type('text/plain; charset=utf-8');
        return res.send(`read=m-1006=k${nextExpectedK},no,1,1,45,No,,,,,1,Ok,none`);
    } catch (err) {
        console.error('Yemot endpoint error:', err);
        res.type('text/plain; charset=utf-8');
        return res.send('read=m-1006=k1,no,1,1,45,No,,,,,1,Ok,none');
    }
});

// ============================================================================
// 6. חיבור WebSocket בזמן אמת (מקרן + שלטי סמארטפון /play + שלט-ספה /remote + WebRTC)
// ============================================================================
wss.on('connection', (ws, req) => {
    const parsedUrl = req && req.url ? url.parse(req.url, true) : { query: {} };
    const initialRoomCode = sanitizeRoomCode(parsedUrl.query && parsedUrl.query.room) || DEFAULT_ROOM_CODE;
    const initialRoom = getOrCreateRoom(initialRoomCode);

    ws.clientId = `c_${clientIdSequence++}_${Math.random().toString(36).slice(2, 6)}`;
    ws.roomCode = initialRoom.code;
    ws.isAlive = true;
    ws.role = 'projector';
    ws.houseId = null;
    ws.playerName = '';
    ws.rtcJoined = false;
    ws.videoActive = false;
    ws.micActive = false;

    ws.on('pong', () => {
        ws.isAlive = true;
    });

    safeSend(ws, buildInitialSyncPayload(initialRoom, ws));

    ws.on('message', (rawMsg) => {
        ws.isAlive = true;
        try {
            const data = JSON.parse(rawMsg);
            if (!data || !data.type) return;

            if (data.type === 'PING') {
                safeSend(ws, {
                    type: 'PONG',
                    clientSentAt: data.clientSentAt || null,
                    serverTime: Date.now()
                });
                return;
            }

            if (data.type === 'CREATE_ROOM') {
                const requestedCode = sanitizeRoomCode(data.roomCode);
                const newRoom = requestedCode && !activeRooms.has(requestedCode)
                    ? createRoomSession(requestedCode, data)
                    : createRoomSession(generateUniqueRoomCode(), data);

                ws.roomCode = newRoom.code;
                ws.role = 'projector';
                scheduleRoomsPersist();
                safeSend(ws, {
                    type: 'ROOM_CREATED',
                    roomCode: newRoom.code,
                    pin: newRoom.gameState.pin,
                    sync: buildInitialSyncPayload(newRoom, ws)
                });
                return;
            }

            if (data.type === 'JOIN_ROOM' && data.roomCode) {
                const targetRoom = getOrCreateRoom(data.roomCode);
                ws.roomCode = targetRoom.code;
                if (data.role === 'projector' || data.role === 'player' || data.role === 'remote') {
                    ws.role = data.role;
                }
                safeSend(ws, buildInitialSyncPayload(targetRoom, ws));
                return;
            }

            let room = getClientRoom(ws);

            // --- הודעות ממסך המקרן הראשי (Projector) ---
            if (data.type === 'REGISTER_PROJECTOR') {
                if (data.roomCode) {
                    room = getOrCreateRoom(data.roomCode);
                    ws.roomCode = room.code;
                }
                ws.role = 'projector';
                safeSend(ws, {
                    type: 'PLAYERS_UPDATED',
                    roomCode: room.code,
                    participantMode: room.participantMode || 'teams',
                    houses: room.participantMode === 'individuals' ? room.gameState.houses : undefined,
                    onlinePlayers: getOnlinePlayersSummary(room)
                });
                safeSend(ws, {
                    type: 'LOBBY_UPDATED',
                    roomCode: room.code,
                    lobby: buildLobbySnapshot(room)
                });
                return;
            }

            if (data.type === 'REQUEST_LOBBY') {
                safeSend(ws, {
                    type: 'LOBBY_UPDATED',
                    roomCode: room.code,
                    lobby: buildLobbySnapshot(room)
                });
                return;
            }

            if (data.type === 'MAP_PHONE_QUICK') {
                if (mapSinglePhoneInState(room, data.phone, data.houseId)) {
                    broadcastLobbyUpdate(room);
                    scheduleRoomsPersist();
                }
                return;
            }

            if (data.type === 'UNMAP_PHONE_QUICK') {
                if (unmapSinglePhoneInState(room, data.phone)) {
                    broadcastLobbyUpdate(room);
                    scheduleRoomsPersist();
                }
                return;
            }

            if (data.type === 'SYNC_GAME_STATE') {
                if (data.roomCode) {
                    room = getOrCreateRoom(data.roomCode);
                    ws.roomCode = room.code;
                }
                ws.role = 'projector';
                const gs = room.gameState;

                if (typeof data.hostTitle === 'string' && data.hostTitle.trim()) {
                    room.hostTitle = data.hostTitle.trim().slice(0, 60);
                }
                if (typeof data.eventPreset === 'string' && data.eventPreset.trim()) {
                    room.eventPreset = data.eventPreset.trim().slice(0, 32);
                }
                if (data.participantMode === 'individuals' || data.participantMode === 'teams') {
                    room.participantMode = data.participantMode;
                    gs.participantMode = data.participantMode;
                }
                if (typeof data.pin === 'string' && data.pin.trim().length >= 2) {
                    gs.pin = data.pin.trim();
                }
                if (typeof data.phoneNumber === 'string' && data.phoneNumber.trim()) {
                    gs.phoneNumber = data.phoneNumber.trim();
                }
                if (data.phoneExt !== undefined && String(data.phoneExt).trim()) {
                    gs.phoneExt = String(data.phoneExt).trim();
                }
                if (typeof data.meetFallbackUrl === 'string') {
                    gs.meetFallbackUrl = data.meetFallbackUrl.trim();
                }

                if (Array.isArray(data.houses) && data.houses.length > 0) {
                    let incomingPhonesCount = 0;
                    data.houses.forEach((h) => {
                        if (Array.isArray(h.phones)) {
                            h.phones.forEach((p) => {
                                const clean = normalizePhone(p);
                                if (clean !== 'unknown' && clean.length >= 7) {
                                    incomingPhonesCount += 1;
                                }
                            });
                        }
                    });

                    const shouldReplacePhones = incomingPhonesCount > 0 || data.forceClearPhones === true;
                    const existingPhonesByHouse = new Map();
                    gs.houses.forEach((h) => {
                        existingPhonesByHouse.set(Number(h.id), Array.isArray(h.phones) ? h.phones.slice() : []);
                    });

                    if (shouldReplacePhones) {
                        gs.phoneToHouseId.clear();
                    }

                    gs.houses = data.houses.map((h) => {
                        const id = Number(h.id);
                        let phones = [];
                        if (shouldReplacePhones) {
                            const seen = new Set();
                            (Array.isArray(h.phones) ? h.phones : []).forEach((p) => {
                                const clean = normalizePhone(p);
                                if (clean !== 'unknown' && clean.length >= 7 && !seen.has(clean)) {
                                    seen.add(clean);
                                    phones.push(clean);
                                    gs.phoneToHouseId.set(clean, id);
                                    rememberPhoneRoom(clean, room.code);
                                }
                            });
                        } else {
                            phones = existingPhonesByHouse.get(id) || [];
                        }
                        return {
                            id,
                            name: h.name || '',
                            shortName: h.shortName || h.name || '',
                            icon: h.icon || '🏠',
                            color: h.color || '#fbbf24',
                            score: Number(h.score || 0),
                            phones
                        };
                    });
                }

                if (data.screen && typeof data.screen === 'object') {
                    gs.screen = { ...gs.screen, ...data.screen };
                }

                broadcastPlayerSync(room);
                broadcastLobbyUpdate(room);
                scheduleRoomsPersist();
                return;
            }

            if (data.type === 'START_READING') {
                ws.role = 'projector';
                const gs = room.gameState;
                const cr = room.currentRound;
                cr.active = false;
                cr.paused = false;
                cr.pausedAt = null;
                cr.responsesByPhone.clear();
                cr.responsesByHouseId.clear();
                cr.roundId = data.roundId || `read_${Date.now()}`;

                gs.screen = {
                    phase: 'reading',
                    stageId: data.stageId || null,
                    stageTitle: data.stageTitle || '',
                    stageTheme: data.stageTheme || (data.stageId ? `candle-theme-${data.stageId}` : ''),
                    questionTag: data.questionTag || '',
                    questionTitle: data.questionTitle || '',
                    questionText: data.questionText || '',
                    options: Array.isArray(data.options) ? data.options : [],
                    isGolden: Boolean(data.isGolden),
                    isPoll: Boolean(data.isPoll),
                    durationSec: Number(data.durationSec || 10),
                    readDelaySec: Number(data.readDelaySec || 8),
                    extraTimeLabel: String(data.extraTimeLabel || ''),
                    phaseStartedAt: Date.now(),
                    paused: Boolean(gs.showPaused),
                    pauseReason: gs.pauseReason || '',
                    reveal: null,
                    buzzerWinner: null
                };
                broadcastPlayerSync(room);
                broadcastRemoteSync(room);
                return;
            }

            if (data.type === 'START_ROUND') {
                ws.role = 'projector';
                const gs = room.gameState;
                const mode = data.mode === 'buzzer' ? 'buzzer' : 'quiz';

                room.currentRound = {
                    active: true,
                    paused: Boolean(gs.showPaused),
                    pausedAt: gs.showPaused ? Date.now() : null,
                    mode,
                    roundId: data.roundId || `r_${Date.now()}`,
                    questionTitle: data.questionTitle || '',
                    startTime: Date.now(),
                    correctAnswer: data.correctAnswer ? String(data.correctAnswer) : null,
                    responsesByPhone: new Map(),
                    responsesByHouseId: new Map()
                };

                gs.screen = {
                    ...gs.screen,
                    phase: mode === 'buzzer' ? 'buzzer_waiting' : 'answering',
                    stageId: data.stageId !== undefined ? data.stageId : gs.screen.stageId,
                    stageTitle: data.stageTitle || gs.screen.stageTitle,
                    stageTheme: data.stageTheme || gs.screen.stageTheme || (data.stageId ? `candle-theme-${data.stageId}` : ''),
                    questionTag: data.questionTag || gs.screen.questionTag,
                    questionTitle: data.questionTitle || gs.screen.questionTitle,
                    questionText: data.questionText || data.questionTitle || gs.screen.questionText,
                    options: Array.isArray(data.options) && data.options.length ? data.options : gs.screen.options,
                    isGolden: data.isGolden !== undefined ? Boolean(data.isGolden) : gs.screen.isGolden,
                    isPoll: data.isPoll !== undefined ? Boolean(data.isPoll) : gs.screen.isPoll,
                    durationSec: Number(data.durationSec || gs.screen.durationSec || 10),
                    extraTimeLabel: data.extraTimeLabel !== undefined ? String(data.extraTimeLabel || '') : (gs.screen.extraTimeLabel || ''),
                    phaseStartedAt: room.currentRound.startTime,
                    paused: Boolean(gs.showPaused),
                    pauseReason: gs.pauseReason || '',
                    reveal: null,
                    buzzerWinner: null
                };

                broadcastToRoomRole(room, 'projector', {
                    type: 'ROUND_STARTED',
                    roomCode: room.code,
                    roundId: room.currentRound.roundId,
                    startTime: room.currentRound.startTime
                });
                broadcastPlayerSync(room);
                broadcastRemoteSync(room);
                return;
            }

            if (data.type === 'SHOW_PAUSED' || data.type === 'PAUSE_ROUND') {
                setShowPausedState(room, Boolean(data.paused), data.reason);
                return;
            }

            if (data.type === 'STOP_ROUND') {
                const gs = room.gameState;
                const cr = room.currentRound;
                cr.active = false;
                cr.paused = false;
                cr.pausedAt = null;

                if (data.reveal) {
                    gs.screen.phase = 'revealed';
                    gs.screen.reveal = data.reveal;
                } else if (data.nextPhase) {
                    gs.screen.phase = data.nextPhase;
                } else if (
                    gs.screen.phase === 'answering' ||
                    gs.screen.phase === 'reading' ||
                    gs.screen.phase === 'buzzer_waiting'
                ) {
                    gs.screen.phase = 'idle';
                }

                broadcastToRoomRole(room, 'projector', {
                    type: 'ROUND_STOPPED',
                    roomCode: room.code,
                    roundId: cr.roundId,
                    allVotes: getSortedResponses(room)
                });
                broadcastPlayerSync(room);
                broadcastRemoteSync(room);
                return;
            }

            if (data.type === 'REVEAL_RESULT') {
                const gs = room.gameState;
                room.currentRound.active = false;
                room.currentRound.paused = false;

                if (Array.isArray(data.houses)) {
                    const existingPhonesByHouse = new Map();
                    gs.houses.forEach((h) => {
                        existingPhonesByHouse.set(Number(h.id), Array.isArray(h.phones) ? h.phones.slice() : []);
                    });
                    gs.houses = data.houses.map((h) => {
                        const id = Number(h.id);
                        return {
                            id,
                            name: h.name || '',
                            shortName: h.shortName || h.name || '',
                            icon: h.icon || '🏠',
                            color: h.color || '#fbbf24',
                            score: Number(h.score || 0),
                            phones: Array.isArray(h.phones) && h.phones.length > 0
                                ? h.phones.map(normalizePhone).filter((p) => p !== 'unknown')
                                : (existingPhonesByHouse.get(id) || [])
                        };
                    });
                }
                gs.screen.phase = 'revealed';
                gs.screen.reveal = data.reveal || null;
                broadcastPlayerSync(room);
                broadcastRemoteSync(room);
                scheduleRoomsPersist();
                return;
            }

            if (data.type === 'SIMULATE_VOTE' && room.currentRound.active) {
                registerIncomingVote(room, {
                    phone: data.phone,
                    houseId: data.houseId || null,
                    answer: data.answer,
                    source: 'sim'
                });
                return;
            }

            // --- הודעות משחקנים בשלט הסמארטפון וחו"ל (/play) ---
            if (data.type === 'JOIN_PLAYER') {
                const requestedRoomCode = sanitizeRoomCode(data.roomCode);
                if (requestedRoomCode) {
                    const targetRoom = getRoom(requestedRoomCode);
                    if (!targetRoom) {
                        safeSend(ws, { type: 'JOIN_ERROR', message: `המשחק לא נמצא – בדקו את הקישור מול המארח.` });
                        return;
                    }
                    room = targetRoom;
                    ws.roomCode = room.code;
                }

                const requestedPin = String(data.pin || '').trim();
                if (room.gameState.pin && requestedPin !== room.gameState.pin) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'קוד הכניסה (PIN) שגוי – בדקו מול המסך.' });
                    return;
                }

                const houseId = Number(data.houseId);
                let house = houseId ? getHouseById(room, houseId) : null;

                if (!house && room.participantMode === 'individuals') {
                    const typedName = String(data.playerName || '').trim();
                    if (!typedName) {
                        safeSend(ws, { type: 'JOIN_ERROR', message: 'נא להקליד את שמכם הפרטי כדי להצטרף למשחק.' });
                        return;
                    }
                    house = ensureIndividualPlayer(room, { playerName: typedName });
                    if (!house) {
                        safeSend(ws, { type: 'JOIN_ERROR', message: `המשחק הגיע לתקרה של ${MAX_PLAYERS} משתתפים.` });
                        return;
                    }
                }

                if (!house) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'נא לבחור קבוצה / בית מהרשימה.' });
                    return;
                }

                ws.role = 'player';
                ws.houseId = house.id;
                ws.playerName = String(data.playerName || house.shortName).trim().slice(0, 28);

                safeSend(ws, {
                    type: 'JOIN_OK',
                    roomCode: room.code,
                    participantMode: room.participantMode || 'teams',
                    clientId: ws.clientId,
                    house,
                    sync: buildPlayerSyncPayload(room, house.id)
                });

                broadcastToRoomRole(room, 'projector', {
                    type: 'PLAYERS_UPDATED',
                    roomCode: room.code,
                    participantMode: room.participantMode || 'teams',
                    houses: room.participantMode === 'individuals' ? room.gameState.houses : undefined,
                    joined: {
                        clientId: ws.clientId,
                        houseId: house.id,
                        houseName: house.name,
                        houseIcon: house.icon,
                        playerName: ws.playerName
                    },
                    onlinePlayers: getOnlinePlayersSummary(room)
                });
                broadcastLobbyUpdate(room);
                return;
            }

            // --- שלט-הספה המינימלי (/remote/:roomCode) ---
            if (data.type === 'JOIN_REMOTE') {
                const requestedRoomCode = sanitizeRoomCode(data.roomCode);
                if (requestedRoomCode) {
                    const targetRoom = getRoom(requestedRoomCode);
                    if (!targetRoom) {
                        safeSend(ws, { type: 'REMOTE_ERROR', message: `המשחק לא נמצא.` });
                        return;
                    }
                    room = targetRoom;
                    ws.roomCode = room.code;
                }

                const requestedPin = String(data.pin || '').trim();
                if (!room.isDemo && room.gameState.pin && requestedPin !== room.gameState.pin) {
                    safeSend(ws, { type: 'REMOTE_ERROR', message: 'קוד PIN שגוי לחיבור שלט-הספה.' });
                    return;
                }

                ws.role = 'remote';
                const lobby = buildLobbySnapshot(room);
                safeSend(ws, {
                    type: 'REMOTE_OK',
                    roomCode: room.code,
                    hostTitle: room.hostTitle,
                    showPaused: Boolean(room.gameState.showPaused),
                    phase: room.gameState.screen.phase || 'idle',
                    stageTitle: room.gameState.screen.stageTitle || '',
                    connectedCount: lobby.connectedCount,
                    totalHouses: lobby.totalHouses,
                    participantMode: room.participantMode || 'teams'
                });
                return;
            }

            if (data.type === 'REMOTE_CMD') {
                if (ws.role !== 'remote') return;
                const allowedCommands = new Set([
                    'toggle_freeze', 'next', 'prev', 'toggle_mute', 'cycle_theme', 'skip_read', 'reveal'
                ]);
                const cmd = String(data.command || '').trim();
                if (!allowedCommands.has(cmd)) return;

                broadcastToRoomRole(room, 'projector', {
                    type: 'REMOTE_CMD',
                    roomCode: room.code,
                    command: cmd,
                    fromId: ws.clientId
                });
                safeSend(ws, { type: 'REMOTE_ACK', command: cmd, ok: true });
                return;
            }

            if (data.type === 'PLAYER_VOTE') {
                if (ws.role !== 'player' || !ws.houseId) {
                    safeSend(ws, { type: 'VOTE_REJECTED', reason: 'not_joined' });
                    return;
                }

                const result = registerIncomingVote(room, {
                    phone: null,
                    houseId: ws.houseId,
                    answer: data.answer,
                    source: 'web'
                });

                if (result.accepted) {
                    safeSend(ws, {
                        type: 'VOTE_ACK',
                        roomCode: room.code,
                        roundId: room.currentRound.roundId,
                        answer: result.entry.answer,
                        elapsedMs: result.entry.elapsedMs,
                        rank: result.entry.rank || 1
                    });
                } else {
                    safeSend(ws, {
                        type: 'VOTE_REJECTED',
                        reason: result.reason
                    });
                }
                return;
            }

            if (data.type === 'OVERSEAS_CHEER') {
                if (ws.role !== 'player' || !ws.houseId) return;

                const now = Date.now();
                const lastTime = lastCheerByClient.get(ws) || 0;
                if (now - lastTime < 3500) {
                    safeSend(ws, { type: 'CHEER_COOLDOWN', waitMs: 3500 - (now - lastTime) });
                    return;
                }
                lastCheerByClient.set(ws, now);

                const house = getHouseById(room, ws.houseId);
                const emoji = String(data.emoji || '✈️👏').slice(0, 8);
                const text = String(data.message || 'ד״ש חם!').trim().slice(0, 60);

                broadcastToRoomRole(room, 'projector', {
                    type: 'OVERSEAS_CHEER',
                    roomCode: room.code,
                    houseId: ws.houseId,
                    houseName: house ? house.shortName : `שחקן ${ws.houseId}`,
                    houseIcon: house ? house.icon : '✈️',
                    playerName: ws.playerName || (house ? house.shortName : ''),
                    emoji,
                    message: text,
                    timestamp: now
                });

                safeSend(ws, { type: 'CHEER_SENT', emoji, message: text });
                return;
            }

            // --- מנוע WebRTC Signaling דו-כיווני מבודד לחדר ---
            if (data.type === 'RTC_JOIN') {
                ws.rtcJoined = true;
                ws.videoActive = Boolean(data.videoActive);
                ws.micActive = Boolean(data.micActive);

                const house = ws.houseId ? getHouseById(room, ws.houseId) : null;
                const peerInfo = {
                    peerId: ws.clientId,
                    role: ws.role,
                    houseId: ws.houseId || null,
                    houseName: ws.role === 'projector'
                        ? 'אולפן השידור 🎙️'
                        : (house ? house.name : `משתתף ${ws.houseId || ''}`),
                    houseShortName: ws.role === 'projector'
                        ? 'אולפן השידור'
                        : (house ? house.shortName : ''),
                    houseIcon: ws.role === 'projector' ? '🎙️' : (house ? house.icon : '✈️'),
                    playerName: ws.playerName || '',
                    videoActive: ws.videoActive,
                    micActive: ws.micActive
                };

                const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                safeSend(ws, {
                    type: 'RTC_PEERS_LIST',
                    peers: getActiveRtcPeers(room, oppositeRole)
                });

                broadcastToRoomRole(room, oppositeRole, {
                    type: 'RTC_PEER_JOINED',
                    peer: peerInfo
                }, ws);

                if (ws.role === 'projector') {
                    broadcastPlayerSync(room);
                } else {
                    broadcastToRoomRole(room, 'projector', {
                        type: 'PLAYERS_UPDATED',
                        roomCode: room.code,
                        onlinePlayers: getOnlinePlayersSummary(room)
                    });
                    broadcastLobbyUpdate(room);
                }
                return;
            }

            if (data.type === 'RTC_LEAVE') {
                if (ws.rtcJoined) {
                    ws.rtcJoined = false;
                    ws.videoActive = false;
                    ws.micActive = false;
                    const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                    broadcastToRoomRole(room, oppositeRole, {
                        type: 'RTC_PEER_LEFT',
                        peerId: ws.clientId,
                        houseId: ws.houseId || null
                    }, ws);

                    if (ws.role === 'projector') {
                        broadcastPlayerSync(room);
                    } else {
                        broadcastToRoomRole(room, 'projector', {
                            type: 'PLAYERS_UPDATED',
                            roomCode: room.code,
                            onlinePlayers: getOnlinePlayersSummary(room)
                        });
                        broadcastLobbyUpdate(room);
                    }
                }
                return;
            }

            if (data.type === 'RTC_MEDIA_STATE') {
                ws.videoActive = Boolean(data.videoActive);
                ws.micActive = Boolean(data.micActive);
                const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                broadcastToRoomRole(room, oppositeRole, {
                    type: 'RTC_PEER_STATE',
                    peerId: ws.clientId,
                    houseId: ws.houseId || null,
                    videoActive: ws.videoActive,
                    micActive: ws.micActive
                }, ws);
                if (ws.role === 'player') {
                    broadcastLobbyUpdate(room);
                }
                return;
            }

            if (data.type === 'RTC_REQUEST_OFFER') {
                const house = ws.houseId ? getHouseById(room, ws.houseId) : null;
                broadcastToRoomRole(room, 'projector', {
                    type: 'RTC_REQUEST_OFFER',
                    peer: {
                        peerId: ws.clientId,
                        role: ws.role,
                        houseId: ws.houseId || null,
                        houseName: house ? house.name : `משתתף ${ws.houseId || ''}`,
                        houseShortName: house ? house.shortName : '',
                        houseIcon: house ? house.icon : '✈️',
                        playerName: ws.playerName || '',
                        videoActive: ws.videoActive,
                        micActive: ws.micActive
                    }
                });
                return;
            }

            if (data.type === 'RTC_OFFER' && data.targetId && data.sdp) {
                const target = findClientByIdInRoom(room, data.targetId);
                if (target) {
                    safeSend(target, {
                        type: 'RTC_OFFER',
                        fromId: ws.clientId,
                        fromRole: ws.role,
                        houseId: ws.houseId || null,
                        sdp: data.sdp
                    });
                }
                return;
            }

            if (data.type === 'RTC_ANSWER' && data.targetId && data.sdp) {
                const target = findClientByIdInRoom(room, data.targetId);
                if (target) {
                    safeSend(target, {
                        type: 'RTC_ANSWER',
                        fromId: ws.clientId,
                        fromRole: ws.role,
                        houseId: ws.houseId || null,
                        sdp: data.sdp
                    });
                }
                return;
            }

            if (data.type === 'RTC_ICE' && data.targetId && data.candidate) {
                const target = findClientByIdInRoom(room, data.targetId);
                if (target) {
                    safeSend(target, {
                        type: 'RTC_ICE',
                        fromId: ws.clientId,
                        candidate: data.candidate
                    });
                }
                return;
            }

            if (data.type === 'RTC_TALK_MODE') {
                broadcastToRoomRole(room, 'player', {
                    type: 'RTC_TALK_MODE',
                    active: Boolean(data.active),
                    message: data.message || (data.active ? '🎤 האולפן מדבר איתכם עכשיו בשידור חי!' : '')
                });
            }
        } catch (err) {
            console.error('WebSocket message error:', err.message);
        }
    });

    ws.on('close', () => {
        const room = getRoom(ws.roomCode);
        if (!room) return;

        if (ws.rtcJoined) {
            const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
            broadcastToRoomRole(room, oppositeRole, {
                type: 'RTC_PEER_LEFT',
                peerId: ws.clientId,
                houseId: ws.houseId || null
            }, ws);
            if (ws.role === 'projector') {
                broadcastPlayerSync(room);
            }
        }

        if (ws.role === 'player') {
            broadcastToRoomRole(room, 'projector', {
                type: 'PLAYERS_UPDATED',
                roomCode: room.code,
                onlinePlayers: getOnlinePlayersSummary(room)
            });
            broadcastLobbyUpdate(room);
        }
    });
});

// ============================================================================
// 7. Heartbeat כל 20 שנ׳ + ניקוי שיחות ימות המשיח וחדרים זמניים לא פעילים
// ============================================================================
const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
        if (ws.isAlive === false) {
            try {
                ws.terminate();
            } catch (e) {}
            return;
        }
        ws.isAlive = false;
        try {
            ws.ping();
        } catch (e) {}
    });
}, 20000);

const yemotPresenceCleanupInterval = setInterval(() => {
    const now = Date.now();

    activeRooms.forEach((room) => {
        let changed = false;
        room.activeYemotCalls.forEach((info, callId) => {
            if (now - info.lastSeenAt > 115000) {
                room.activeYemotCalls.delete(callId);
                if (markPhoneCallEnded(room, info.phone, callId)) {
                    changed = true;
                }
            }
        });
        if (changed) {
            broadcastLobbyUpdate(room);
        }

        // חדרים עם בעל חשבון (ownerEmail) או חדר 2026 / DEMO לא נמחקים אוטומטית
        if (
            room.code !== DEFAULT_ROOM_CODE &&
            room.code !== DEMO_ROOM_CODE &&
            !room.ownerEmail &&
            now - room.lastActivityAt > IDLE_ROOM_TTL_MS
        ) {
            const counts = getRoomConnectionCounts(room);
            if (counts.projectors === 0 && counts.players === 0 && counts.activePhones === 0) {
                if (room.lobbyBroadcastTimer) clearTimeout(room.lobbyBroadcastTimer);
                activeRooms.delete(room.code);
            }
        }
    });

    phoneToRoomMemory.forEach((rec, phoneKey) => {
        if (now - rec.updatedAt > PHONE_ROOM_MEMORY_TTL_MS) {
            phoneToRoomMemory.delete(phoneKey);
        }
    });
}, 30000);

wss.on('close', () => {
    clearInterval(heartbeatInterval);
    clearInterval(yemotPresenceCleanupInterval);
    activeRooms.forEach((room) => {
        if (room.lobbyBroadcastTimer) {
            clearTimeout(room.lobbyBroadcastTimer);
            room.lobbyBroadcastTimer = null;
        }
    });
});

const PORT = process.env.PORT || 3000;
restoreRoomsSnapshot().finally(() => {
    server.listen(PORT, () => {
        console.log(`Or HaErua Studio Pro Server v6.0 listening on port ${PORT} (Default Room: #${DEFAULT_ROOM_CODE}, Demo: #${DEMO_ROOM_CODE})`);
    });
});