/**
 * ============================================================================
 * שרת הקליקרים, הלובי החי, הווידאו הדו-כיווני ומפיק ה-AI – "אור האירוע" (v7.0 Pro)
 * קובץ: server.js (גרסה מלאה, נקייה ומאוזנת – 0 תלויות npm חדשות)
 *
 * שדרוגי v7.0 Pro:
 * 1. מנוע צ׳אט מפיק AI (POST /api/ai/chat-interview): מראיין את המארח בעברית טבעית,
 *    אוסף שמות, קבוצות, סיפורים פנימיים ובחירת סגנון (עוקצני/ציני/מחבר/מפרגן/מיקס)
 * 2. מנוע הפקת 8 שלבים מלאים (POST /api/ai/build-full-game): מייצר משחק שלם לכל 8 השלבים
 *    כולל שאלות, תשובות, הסברים, סקרים, באזזר, תעודות, משימות גלגל ובחירת גמר
 * 3. ברירת מחדל אוניברסלית ('universal') לכל חדר/אירוע חדש (ללא חנוכה עד שנבחר)
 * 4. שימור 100% של כל המנוע הקיים: חדר 2026, DEMO (מוגן מדריסה), Google Auth, OTP,
 *    Workspace Bootstrap, ימות המשיח, קהל עד 250, WebRTC, שדרן AI וגיבוי Redis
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
app.use(express.json({
    limit: '3mb',
    verify: (req, res, buf) => {
        if (buf && buf.length) {
            req.rawBody = buf.toString('utf8');
        }
    }
}));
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

const PHONE_ROOM_MEMORY_TTL_MS = 12 * 60 * 60 * 1000;
const IDLE_ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const DEMO_ROOM_CODE = 'DEMO';
const MAX_PLAYERS = 250;
const MAX_PREVIEW_QUESTIONS = 3;

const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const SUPPORT_EMAIL = String(process.env.SUPPORT_EMAIL || 'or.haerua.app@gmail.com').trim();
const ADMIN_EMAILS = String(process.env.ADMIN_EMAIL || SUPPORT_EMAIL)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
const AUTH_SECRET = String(
    process.env.AUTH_SECRET || process.env.BILLING_WEBHOOK_SECRET || 'or_haerua_v7_hmac_secret_2026'
).trim();
const RESEND_API_KEY = String(process.env.RESEND_API_KEY || '').trim();
const MAIL_FROM = String(process.env.MAIL_FROM || 'אור האירוע <onboarding@resend.dev>').trim();

const UPSTASH_REDIS_REST_URL = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const UPSTASH_REDIS_REST_TOKEN = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const REDIS_SNAPSHOT_KEY = String(process.env.REDIS_SNAPSHOT_KEY || 'hanukkah_saas_rooms_snapshot_v50').trim();
const LOCAL_SNAPSHOT_PATH = path.join(__dirname, '.rooms_snapshot.json');

const BILLING_WEBHOOK_SECRET = String(process.env.BILLING_WEBHOOK_SECRET || '').trim();
const DODO_WEBHOOK_SECRET = String(process.env.DODO_WEBHOOK_SECRET || '').trim();
const DODO_PRODUCT_WEB_249 = String(process.env.DODO_PRODUCT_WEB_249 || '').trim();
const DODO_PRODUCT_STUDIO_499 = String(process.env.DODO_PRODUCT_STUDIO_499 || '').trim();
const DODO_PRODUCT_PRO_1690 = String(process.env.DODO_PRODUCT_PRO_1690 || '').trim();
const DODO_CHECKOUT_WEB_249 = String(process.env.DODO_CHECKOUT_WEB_249 || '').trim();
const DODO_CHECKOUT_STUDIO_499 = String(process.env.DODO_CHECKOUT_STUDIO_499 || '').trim();
const DODO_CHECKOUT_PRO_1690 = String(process.env.DODO_CHECKOUT_PRO_1690 || '').trim();

const PLAN_CATALOG = {
    web_249: {
        id: 'web_249',
        name: 'חבילת סמארטפון וחו״ל (Web)',
        priceNis: 249,
        yemotEnabled: false,
        aiHostEnabled: false,
        dodoProductId: DODO_PRODUCT_WEB_249,
        checkoutUrl: DODO_CHECKOUT_WEB_249
    },
    studio_499: {
        id: 'studio_499',
        name: 'חבילת אולפן פרימיום (כשר + AI)',
        priceNis: 499,
        yemotEnabled: true,
        aiHostEnabled: true,
        dodoProductId: DODO_PRODUCT_STUDIO_499,
        checkoutUrl: DODO_CHECKOUT_STUDIO_499
    },
    pro_1690: {
        id: 'pro_1690',
        name: 'מנוי מפיקים ומוסדות (שנתי)',
        priceNis: 1690,
        yemotEnabled: true,
        aiHostEnabled: true,
        dodoProductId: DODO_PRODUCT_PRO_1690,
        checkoutUrl: DODO_CHECKOUT_PRO_1690
    }
};

// מעקב תשלומי Dodo Payments למניעת עיבוד כפול + מנויים שנתיים פעילים (Pro Annual)
const processedDodoPayments = new Map();
const proAnnualSubscribers = new Map();

function isProAnnualEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return false;
    const rec = proAnnualSubscribers.get(clean);
    if (!rec) return false;
    if (rec.expiresAt && Date.now() > Number(rec.expiresAt)) {
        proAnnualSubscribers.delete(clean);
        return false;
    }
    return true;
}

function resolveDodoPlan(productId, amount) {
    const pid = String(productId || '').trim();
    if (pid && DODO_PRODUCT_PRO_1690 && pid === DODO_PRODUCT_PRO_1690) return PLAN_CATALOG.pro_1690;
    if (pid && DODO_PRODUCT_STUDIO_499 && pid === DODO_PRODUCT_STUDIO_499) return PLAN_CATALOG.studio_499;
    if (pid && DODO_PRODUCT_WEB_249 && pid === DODO_PRODUCT_WEB_249) return PLAN_CATALOG.web_249;
    const num = Number(amount || 0);
    if (num >= 1500) return PLAN_CATALOG.pro_1690;
    if (num >= 400) return PLAN_CATALOG.studio_499;
    return PLAN_CATALOG.web_249;
}

function verifyDodoWebhookSignature(rawBody, webhookId, webhookTimestamp, webhookSignature, secret) {
    try {
        if (!rawBody || !webhookId || !webhookTimestamp || !webhookSignature || !secret) {
            return false;
        }
        // הגנה מפני Replay Attacks (חלון זמן של ±10 דקות על webhook-timestamp)
        const tsSec = Number(webhookTimestamp);
        if (Number.isFinite(tsSec) && tsSec > 1000000000) {
            const nowSec = Math.floor(Date.now() / 1000);
            if (Math.abs(nowSec - tsSec) > 600) {
                return false;
            }
        }
        const cleanSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
        const secretBytes = Buffer.from(cleanSecret, 'base64');
        const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
        const expectedSig = crypto
            .createHmac('sha256', secretBytes)
            .update(signedContent, 'utf8')
            .digest('base64');
        const expectedBuf = Buffer.from(expectedSig, 'utf8');

        return String(webhookSignature)
            .trim()
            .split(/\s+/)
            .some((part) => {
                const pieces = part.split(',');
                const sigVal = pieces.length > 1 ? pieces[1] : pieces[0];
                if (!sigVal) return false;
                const incomingBuf = Buffer.from(sigVal.trim(), 'utf8');
                return incomingBuf.length === expectedBuf.length && crypto.timingSafeEqual(incomingBuf, expectedBuf);
            });
    } catch (err) {
        return false;
    }
}

// ============================================================================
// 1B. קבועי AI, ערכות נושא, סגנונות טון וקבוצות ברירת מחדל
// ============================================================================
const GEMINI_API_KEY = String(process.env.GEMINI_API_KEY || '').trim();
const GEMINI_TEXT_MODEL = String(process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash').trim();
const GEMINI_TTS_MODEL = String(process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts').trim();
const GEMINI_VOICE_NAME = String(process.env.GEMINI_VOICE_NAME || 'Fenrir').trim();
const MAX_AI_CLIPS_PER_ROOM = 70;

const WEB_VIRTUAL_PHONE_PREFIX = '05999700';
const WEB_LARGE_VIRTUAL_PREFIX = '059996';

const VALID_EVENT_PRESETS = new Set([
    'universal',
    'sheva_brachot',
    'birthday_barmitzvah',
    'holidays',
    'gibush_corporate',
    'hanukkah'
]);

const AI_TONE_STYLES = {
    balanced: {
        id: 'balanced',
        label: '🎭 מיקס מאוזן (מומלץ!)',
        promptGuidance: 'שילוב מאוזן ושמח של הומור קליל, עקיצות עדינות ומכבדות, וגם רגעים מרגשים ומפרגנים.'
    },
    sarcastic: {
        id: 'sarcastic',
        label: '😈 עוקצני ומצחיק',
        promptGuidance: 'הומור עוקצני, חד ומצחיק בסגנון סטנדאפ משפחתי חברי — ירידות קלילות ואוהבות על הרגלים ופדיחות, תמיד ברוח טובה ומכבדת.'
    },
    cynical: {
        id: 'cynical',
        label: '😏 ציני-שנון',
        promptGuidance: 'הומור ציני-יבש, שנון ומתוחכם עם תשובות מלכודת מפתיעות והסברים חדים עם קריצה.'
    },
    heartwarming: {
        id: 'heartwarming',
        label: '💖 מחבר ומרגש',
        promptGuidance: 'טון חם, מרגש ומחבר המדגיש אהבה, זיכרונות יפים, הוקרת תודה וחיבור עמוק בין המשתתפים.'
    },
    supportive: {
        id: 'supportive',
        label: '🎉 מפרגן וחגיגי',
        promptGuidance: 'אווירה חגיגית, מרימה ומפרגנת במיוחד המתאימה לכל הגילאים ולמשפחות וקהילות שמרניות.'
    }
};

const INDIVIDUAL_ICON_PALETTE = [
    '🌟', '🦁', '🎯', '🔥', '🏆', '🎉', '💎', '🚀', '🌈', '🎵',
    '👑', '⚡', '🦅', '🍀', '🎈', '☀️', '🎸', '🏅', '🧭', '✨'
];

const INDIVIDUAL_COLOR_PALETTE = [
    '#f59e0b', '#3b82f6', '#10b981', '#ec4899', '#8b5cf6',
    '#06b6d4', '#f97316', '#6366f1', '#14b8a6', '#e11d48',
    '#eab308', '#22c55e', '#0ea5e9', '#a855f7', '#f43f5e'
];

const DEFAULT_HOUSES = [
    { id: 1, name: 'אבא, אמא ונועה', shortName: 'אבא ואמא', icon: '👑', color: '#f59e0b', score: 0, phones: [] },
    { id: 2, name: 'הדסה ואליאב', shortName: 'הדסה ואליאב', icon: '🎶', color: '#3b82f6', score: 0, phones: [] },
    { id: 3, name: 'שרה ומשה', shortName: 'שרה ומשה', icon: '📜', color: '#10b981', score: 0, phones: [] },
    { id: 4, name: 'הודיה', shortName: 'הודיה', icon: '💖', color: '#ec4899', score: 0, phones: [] },
    { id: 5, name: 'ישראל מאיר וחנה', shortName: 'ישראל וחנה', icon: '📚', color: '#8b5cf6', score: 0, phones: [] },
    { id: 6, name: 'יוסף חיים', shortName: 'יוסף חיים', icon: '✈️', color: '#06b6d4', score: 0, phones: [] },
    { id: 7, name: 'שלמה יצחק', shortName: 'שלמה יצחק', icon: '👨‍🍳', color: '#f97316', score: 0, phones: [] },
    { id: 8, name: 'פנחס מנחם ומרית', shortName: 'פנחס ומרית', icon: '🤖', color: '#6366f1', score: 0, phones: [] },
    { id: 9, name: 'חווה ושמואל', shortName: 'חווה ושמואל', icon: '🚴‍♂️', color: '#14b8a6', score: 0, phones: [] },
    { id: 10, name: 'אבישג ושמעון', shortName: 'אבישג ושמעון', icon: '🏙️', color: '#e11d48', score: 0, phones: [] }
];

const DEFAULT_COMMERCIAL_TEAMS = [
    { id: 1, name: 'קבוצה 1 • האלופים', shortName: 'קבוצה 1', icon: '👑', color: '#f59e0b', score: 0, phones: [] },
    { id: 2, name: 'קבוצה 2 • הכוכבים', shortName: 'קבוצה 2', icon: '🌟', color: '#3b82f6', score: 0, phones: [] },
    { id: 3, name: 'קבוצה 3 • הברקים', shortName: 'קבוצה 3', icon: '⚡', color: '#10b981', score: 0, phones: [] },
    { id: 4, name: 'קבוצה 4 • המנצחים', shortName: 'קבוצה 4', icon: '🏆', color: '#ec4899', score: 0, phones: [] },
    { id: 5, name: 'קבוצה 5 • האריות', shortName: 'קבוצה 5', icon: '🦁', color: '#8b5cf6', score: 0, phones: [] },
    { id: 6, name: 'קבוצה 6 • המטאורים', shortName: 'קבוצה 6', icon: '🚀', color: '#06b6d4', score: 0, phones: [] },
    { id: 7, name: 'קבוצה 7 • השמחים', shortName: 'קבוצה 7', icon: '🎉', color: '#f97316', score: 0, phones: [] },
    { id: 8, name: 'קבוצה 8 • היהלומים', shortName: 'קבוצה 8', icon: '💎', color: '#6366f1', score: 0, phones: [] }
];

// ============================================================================
// 2. מנהל החדרים המבודדים (Multi-Room Engine) + גיבוי חי (Redis / Local)
// ============================================================================
const activeRooms = new Map();
const phoneToRoomMemory = new Map();
const lastCheerByClient = new WeakMap();
let clientIdSequence = 1;
let persistTimer = null;
let lastPersistMode = 'memory';
let lastPersistAt = 0;

function sanitizeRoomCode(raw) {
    return String(raw || '').replace(/[^0-9A-Za-z_-]/g, '').trim().slice(0, 12);
}

function normalizeEventPreset(raw, isDefaultPrivate = false) {
    const clean = String(raw || '').trim();
    if (VALID_EVENT_PRESETS.has(clean)) return clean;
    return isDefaultPrivate ? 'hanukkah' : 'universal';
}

function generateUniqueRoomCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = String(1000 + Math.floor(Math.random() * 9000));
        if (!activeRooms.has(candidate) && candidate !== DEFAULT_ROOM_CODE) {
            return candidate;
        }
    }
    return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function createRoomSession(roomCode, opts = {}) {
    const code = sanitizeRoomCode(roomCode) || generateUniqueRoomCode();
    const isDefaultPrivate = code === DEFAULT_ROOM_CODE;
    const isDemo = Boolean(opts.isDemo || code.toUpperCase() === DEMO_ROOM_CODE);
    const participantMode = opts.participantMode === 'individuals' ? 'individuals' : 'teams';
    const baseTeams = participantMode === 'individuals'
        ? []
        : (isDefaultPrivate ? DEFAULT_HOUSES : DEFAULT_COMMERCIAL_TEAMS).map((h) => ({ ...h, phones: [] }));

    const room = {
        code,
        hostTitle: String(opts.hostTitle || (isDefaultPrivate ? 'משפחת תורג׳מן (חדר ראשי)' : 'האירוע שלי')).trim().slice(0, 60),
        eventPreset: normalizeEventPreset(opts.eventPreset, isDefaultPrivate),
        honoreeName: String(opts.honoreeName || '').trim().slice(0, 40),
        participantMode,
        ownerEmail: String(opts.ownerEmail || '').trim().toLowerCase(),
        plan: PLAN_CATALOG[opts.plan] ? opts.plan : 'studio_499',
        paid: Boolean(opts.paid || isDefaultPrivate),
        paidViaSubscription: Boolean(opts.paidViaSubscription),
        previewOnly: isDemo ? true : (opts.previewOnly !== undefined ? Boolean(opts.previewOnly) : !Boolean(opts.paid || isDefaultPrivate)),
        isDemo,
        maxPreviewQuestions: Number(opts.maxPreviewQuestions || MAX_PREVIEW_QUESTIONS),
        createdAt: Number(opts.createdAt || Date.now()),
        lastActivityAt: Number(opts.lastActivityAt || Date.now()),

        gameState: {
            pin: String(opts.pin || (isDemo ? '1234' : code)).trim(),
            phoneNumber: String(opts.phoneNumber || '077-532-9536').trim(),
            phoneExt: String(opts.phoneExt || '7').trim(),
            meetFallbackUrl: String(opts.meetFallbackUrl || '').trim(),
            participantMode,
            showPaused: false,
            pausedAt: null,
            pauseReason: '',
            houses: baseTeams,
            phoneToHouseId: new Map(),
            screen: {
                phase: 'idle',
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
                phaseStartedAt: 0,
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
            mode: 'quiz',
            roundId: null,
            questionTitle: '',
            startTime: 0,
            correctAnswer: null,
            responsesByPhone: new Map(),
            responsesByHouseId: new Map()
        },

        phonePresenceMap: new Map(),
        activeYemotCalls: new Map(),
        recentYemotEvents: [],
        lobbyBroadcastTimer: null,
        aiVoiceCache: new Map(),
        aiPrecacheInFlight: false,
        customContent: opts.customContent && typeof opts.customContent === 'object' ? opts.customContent : null,
        customContentUpdatedAt: Number(opts.customContentUpdatedAt || 0)
    };

    activeRooms.set(code, room);
    return room;
}

function getRoom(roomCode) {
    const code = sanitizeRoomCode(roomCode);
    if (!code) return null;
    if (activeRooms.has(code)) {
        const found = activeRooms.get(code);
        found.lastActivityAt = Date.now();
        return found;
    }
    const upper = code.toUpperCase();
    if (activeRooms.has(upper)) {
        const found = activeRooms.get(upper);
        found.lastActivityAt = Date.now();
        return found;
    }
    return null;
}

function getOrCreateRoom(roomCode) {
    const existing = getRoom(roomCode);
    if (existing) return existing;
    return createRoomSession(roomCode || DEFAULT_ROOM_CODE);
}

function getClientRoom(ws) {
    return getOrCreateRoom((ws && ws.roomCode) || DEFAULT_ROOM_CODE);
}

function rememberPhoneRoom(phone, roomCode) {
    const clean = normalizePhone(phone);
    const code = sanitizeRoomCode(roomCode);
    if (!clean || clean === 'unknown' || !code) return;
    phoneToRoomMemory.set(clean, { roomCode: code, updatedAt: Date.now() });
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
    return getRoom(rec.roomCode);
}

function buildRoomsSnapshot() {
    const roomsArr = [];
    activeRooms.forEach((r) => {
        if (r.isDemo) return;
        roomsArr.push({
            code: r.code,
            hostTitle: r.hostTitle,
            eventPreset: r.eventPreset,
            honoreeName: r.honoreeName,
            participantMode: r.participantMode || 'teams',
            ownerEmail: r.ownerEmail || '',
            plan: r.plan,
            paid: Boolean(r.paid),
            paidViaSubscription: Boolean(r.paidViaSubscription),
            previewOnly: Boolean(r.previewOnly),
            createdAt: r.createdAt,
            lastActivityAt: r.lastActivityAt,
            pin: r.gameState.pin,
            phoneNumber: r.gameState.phoneNumber,
            phoneExt: r.gameState.phoneExt,
            meetFallbackUrl: r.gameState.meetFallbackUrl || '',
            houses: r.gameState.houses,
            phoneToHouseEntries: Array.from(r.gameState.phoneToHouseId.entries()),
            customContent: r.customContent || null,
            customContentUpdatedAt: Number(r.customContentUpdatedAt || 0)
        });
    });

    return {
        version: '7.0-pro',
        savedAt: Date.now(),
        rooms: roomsArr,
        phoneToRoomEntries: Array.from(phoneToRoomMemory.entries()),
        proAnnualEntries: Array.from(proAnnualSubscribers.entries()),
        processedDodoEntries: Array.from(processedDodoPayments.entries()).slice(-300)
    };
}

function applyRoomsSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.rooms)) return 0;
    let restoredCount = 0;

    snapshot.rooms.forEach((saved) => {
        if (!saved || !saved.code || String(saved.code).toUpperCase() === DEMO_ROOM_CODE) return;
        const room = getRoom(saved.code) || createRoomSession(saved.code, {
            hostTitle: saved.hostTitle,
            eventPreset: saved.eventPreset,
            honoreeName: saved.honoreeName,
            participantMode: saved.participantMode,
            ownerEmail: saved.ownerEmail,
            plan: saved.plan,
            paid: saved.paid,
            previewOnly: saved.previewOnly,
            pin: saved.pin,
            phoneNumber: saved.phoneNumber,
            phoneExt: saved.phoneExt,
            meetFallbackUrl: saved.meetFallbackUrl,
            createdAt: saved.createdAt,
            lastActivityAt: saved.lastActivityAt
        });

        room.hostTitle = saved.hostTitle || room.hostTitle;
        room.eventPreset = normalizeEventPreset(saved.eventPreset, room.code === DEFAULT_ROOM_CODE);
        room.honoreeName = saved.honoreeName || '';
        room.participantMode = saved.participantMode === 'individuals' ? 'individuals' : 'teams';
        room.ownerEmail = String(saved.ownerEmail || '').trim().toLowerCase();
        room.plan = PLAN_CATALOG[saved.plan] ? saved.plan : room.plan;
        room.paid = Boolean(saved.paid || room.code === DEFAULT_ROOM_CODE);
        room.paidViaSubscription = Boolean(saved.paidViaSubscription);
        room.previewOnly = saved.previewOnly !== undefined ? Boolean(saved.previewOnly) : !room.paid;
        room.gameState.participantMode = room.participantMode;
        if (saved.pin) room.gameState.pin = String(saved.pin);
        if (saved.phoneNumber) room.gameState.phoneNumber = String(saved.phoneNumber);
        if (saved.phoneExt) room.gameState.phoneExt = String(saved.phoneExt);
        if (typeof saved.meetFallbackUrl === 'string') room.gameState.meetFallbackUrl = saved.meetFallbackUrl;

        if (Array.isArray(saved.houses)) {
            room.gameState.houses = saved.houses;
        }
        room.gameState.phoneToHouseId.clear();
        if (Array.isArray(saved.phoneToHouseEntries)) {
            saved.phoneToHouseEntries.forEach(([p, hId]) => {
                if (p && hId) room.gameState.phoneToHouseId.set(String(p), Number(hId));
            });
        }
        if (saved.customContent && typeof saved.customContent === 'object') {
            room.customContent = saved.customContent;
            room.customContentUpdatedAt = Number(saved.customContentUpdatedAt || saved.customContent.updatedAt || Date.now());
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

    if (Array.isArray(snapshot.proAnnualEntries)) {
        snapshot.proAnnualEntries.forEach(([emailKey, rec]) => {
            if (emailKey && rec && (!rec.expiresAt || Number(rec.expiresAt) > Date.now())) {
                proAnnualSubscribers.set(String(emailKey).toLowerCase(), rec);
            }
        });
    }

    if (Array.isArray(snapshot.processedDodoEntries)) {
        snapshot.processedDodoEntries.forEach(([payId, rec]) => {
            if (payId && rec) {
                processedDodoPayments.set(String(payId), rec);
            }
        });
    }

    return restoredCount;
}

async function persistRoomsSnapshotNow() {
    const snapshot = buildRoomsSnapshot();
    const serialized = JSON.stringify(snapshot);
    lastPersistAt = Date.now();

    if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN && typeof fetch === 'function') {
        try {
            const res = await fetch(`${UPSTASH_REDIS_REST_URL}/set/${encodeURIComponent(REDIS_SNAPSHOT_KEY)}`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}`,
                    'Content-Type': 'text/plain; charset=utf-8'
                },
                body: serialized
            });
            if (res.ok) {
                lastPersistMode = 'upstash_redis';
                return true;
            }
        } catch (err) {
            console.warn('Upstash Redis persist fallback to local:', err.message);
        }
    }

    try {
        fs.writeFileSync(LOCAL_SNAPSHOT_PATH, serialized, 'utf8');
        lastPersistMode = 'local_snapshot';
        return true;
    } catch (err) {
        lastPersistMode = 'memory_only';
        return false;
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

// יצירת חדר ברירת המחדל (2026) + חדר ההצצה האוניברסלי (DEMO)
createRoomSession(DEFAULT_ROOM_CODE, {
    hostTitle: 'משפחת תורג׳מן (חדר ראשי)',
    eventPreset: 'hanukkah',
    participantMode: 'teams',
    paid: true,
    previewOnly: false
});

createRoomSession(DEMO_ROOM_CODE, {
    hostTitle: 'חדר הצצה חי (DEMO)',
    eventPreset: 'universal',
    participantMode: 'teams',
    pin: '1234',
    isDemo: true,
    paid: false,
    previewOnly: true
});

// ============================================================================
// 2C. מנוע הזדהות לקוחות (Google + OTP במייל) ושליחת מיילים אוטומטית (Resend)
// ============================================================================
const emailOtpStore = new Map();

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

function canAccessRoomAsHost(room, authUser) {
    if (!room) return false;
    if (room.isDemo) return true;
    if (!authUser || !authUser.email) return false;
    if (authUser.isAdmin) return true;
    if (room.code === DEFAULT_ROOM_CODE) return false;
    return Boolean(room.ownerEmail && room.ownerEmail.toLowerCase() === authUser.email.toLowerCase());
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
                <div style="background:linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); color:#fef08a; padding:24px; text-align:center;">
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
// 2D. מנוע Workspace Bootstrap (ברירת מחדל אוניברסלית נקייה!)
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
        allVisible: owned.concat(othersForAdmin)
    };
}

function bootstrapUserWorkspace(user, baseUrl, preferredRoomCode = '') {
    let { owned, allVisible } = listEventsForUser(user, baseUrl);
    const cleanPref = sanitizeRoomCode(preferredRoomCode);
    let activeEvent = cleanPref
        ? allVisible.find((ev) => String(ev.roomCode) === cleanPref) || null
        : null;
    let createdAuto = false;

    if (!activeEvent && owned.length === 0 && !user.isAdmin) {
        const displayName = String(user.name || '').trim();
        const autoTitle = displayName ? `האירוע של ${displayName}` : 'האירוע שלי';
        const isProUser = isProAnnualEmail(user.email);
        const newRoom = createRoomSession(generateUniqueRoomCode(), {
            hostTitle: autoTitle.slice(0, 60),
            eventPreset: 'universal',
            honoreeName: displayName.slice(0, 40),
            participantMode: 'teams',
            ownerEmail: user.email,
            plan: isProUser ? 'pro_1690' : 'studio_499',
            paid: isProUser,
            previewOnly: !isProUser
        });
        scheduleRoomsPersist();
        createdAuto = true;

        const refreshed = listEventsForUser(user, baseUrl);
        owned = refreshed.owned;
        allVisible = refreshed.allVisible;
        activeEvent = buildEventResponsePayload(newRoom, baseUrl);

        sendWelcomeEventEmail(user.email, activeEvent).catch(() => {});
    }

    if (!activeEvent) {
        activeEvent = owned[0] || allVisible.find((ev) => ev.roomCode === DEFAULT_ROOM_CODE) || allVisible[0] || null;
    }

    if (!activeEvent) {
        const isAutoPaid = Boolean(user.isAdmin || isProAnnualEmail(user.email));
        const fallbackRoom = createRoomSession(generateUniqueRoomCode(), {
            hostTitle: user.name ? `האירוע של ${user.name}` : 'האירוע שלי',
            eventPreset: 'universal',
            participantMode: 'teams',
            ownerEmail: user.email,
            plan: isProAnnualEmail(user.email) ? 'pro_1690' : 'studio_499',
            paid: isAutoPaid,
            previewOnly: !isAutoPaid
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
// 3. כלי עזר מבודדים לחדר (טלפונים, קהל גדול עד 250, לובי חי ו-WebRTC)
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
// 3B. מנוע השדרן ההיברידי + צ׳אט מפיק ה-AI וייצור כל 8 השלבים (v7.0 Pro)
// ============================================================================
function sanitizeAiClipKey(raw) {
    return String(raw || '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, 64);
}

function stripJsonFences(rawText) {
    const fence = String.fromCharCode(96).repeat(3);
    const startRe = new RegExp(`^${fence}json\\s*`, 'i');
    const anyStartRe = new RegExp(`^${fence}\\s*`, 'i');
    const endRe = new RegExp(`${fence}\\s*$`, 'i');
    return String(rawText || '')
        .trim()
        .replace(startRe, '')
        .replace(anyStartRe, '')
        .replace(endRe, '')
        .trim();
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

// ============================================================================
// 3C. מנוע צ׳אט מפיק ה-AI (v7.0) – ראיון אינטראקטיבי + הפקת כל 8 השלבים!
// ============================================================================
function detectEventPresetFromText(text) {
    const t = String(text || '');
    if (/חנוכה|חנוכייה|סופגני|לביבות|נרות חנוכה/.test(t)) return 'hanukkah';
    if (/שבע ברכות|חתונה|אירוסין|חתן וכלה|חופה|כלה/.test(t)) return 'sheva_brachot';
    if (/יום הולדת|יומולדת|בר מצווה|בת מצווה|יום נישואין|יובל|בן \d+|בת \d+/.test(t)) return 'birthday_barmitzvah';
    if (/גיבוש|ערב צוות|חברה|משרד|בית ספר|ישיבה|תלמידים|מורים|מחלקה/.test(t)) return 'gibush_corporate';
    if (/פורים|פסח|סוכות|ראש השנה|שבועות|חג /.test(t)) return 'holidays';
    return '';
}

function buildFallbackInterviewReply(messages, currentContext = {}) {
    const userMsgs = (Array.isArray(messages) ? messages : [])
        .filter((m) => m && m.role === 'user' && String(m.text || '').trim());
    const joinedText = userMsgs.map((m) => m.text).join('\n');
    const detectedPreset = detectEventPresetFromText(joinedText) || currentContext.eventPreset || 'universal';
    const turnCount = userMsgs.length;

    const extracted = {
        eventPreset: VALID_EVENT_PRESETS.has(detectedPreset) ? detectedPreset : 'universal',
        eventTitle: String(currentContext.eventTitle || '').trim(),
        honoreeName: String(currentContext.honoreeName || '').trim(),
        toneStyle: AI_TONE_STYLES[currentContext.toneStyle] ? currentContext.toneStyle : 'balanced',
        teams: Array.isArray(currentContext.teams) ? currentContext.teams : []
    };

    if (turnCount === 0) {
        return {
            reply: 'היי! אני מפיק האירוע האישי שלך 🎬\nספר לי בקצרה: איזה אירוע חוגגים ולכבוד מי? (למשל: יום הולדת 50 לאבא, שבע ברכות ליוסי וריקי, שבת גיבוש, או ערב משפחתי)',
            extracted,
            readyToBuild: false,
            suggestedReplies: ['🎂 יום הולדת משפחתי', '🥂 שבע ברכות', '🏆 שבת גיבוש / צוות', '🕎 מסיבת חנוכה']
        };
    }

    if (turnCount === 1) {
        return {
            reply: 'איזה כיף! 🙌\nכמה משתתפים או קבוצות יהיו בערב, ומה השמות המרכזיים שתרצה שנשלב בשאלות ובתעודות? (אפשר לכתוב רשימה קצרה של שמות/משפחות)',
            extracted,
            readyToBuild: false,
            suggestedReplies: ['אנחנו 6 קבוצות משפחתיות', 'קהל גדול של כ-40 איש']
        };
    }

    if (turnCount === 2) {
        return {
            reply: 'מעולה! עכשיו לחלק שיהפוך את המשחק לבלתי נשכח 😄\nספר לי 3–5 פרטים מצחיקים או מרגשים על האנשים: משפטים קבועים שלהם, הרגלים, תחביבים, פדיחות חמודות או מאכלים שכולם צוחקים עליהם.',
            extracted,
            readyToBuild: false,
            suggestedReplies: []
        };
    }

    return {
        reply: 'וואו, יש לי כבר חומר מעולה בשביל 8 שלבים מפוצצים! 🔥\nתבחר למטה את הסגנון המדויק שתרצה לשאלות ולתשובות (עוקצני, ציני, מחבר, מפרגן או מיקס) — ואפשר גם להוסיף עוד פרט או ללחוץ ישר על "✨ צור את כל 8 השלבים!"',
        extracted,
        readyToBuild: true,
        suggestedReplies: ['צור עכשיו את כל 8 השלבים!']
    };
}

async function runAiChatInterview(payload = {}) {
    const messages = Array.isArray(payload.messages) ? payload.messages.slice(-14) : [];
    const currentContext = payload.context && typeof payload.context === 'object' ? payload.context : {};
    const fallback = buildFallbackInterviewReply(messages, currentContext);

    if (!GEMINI_API_KEY || typeof fetch !== 'function') {
        return { source: 'smart_interviewer', ...fallback };
    }

    const transcriptText = messages
        .map((m) => `${m.role === 'user' ? 'לקוח' : 'מפיק'}: ${String(m.text || '').trim()}`)
        .join('\n');

    const systemPrompt = [
        'אתה מפיק שעשועוני קליקרים ישראלי חם, שנון, זורם ומקצועי בשיחת צ׳אט בעברית.',
        'מטרתך לראיין את הלקוח בצורה נעימה וקצרה (3–5 הודעות בסך הכול) כדי לאסוף מספיק "חומר זהב" לבניית משחק מלא של 8 שלבים.',
        'מה עליך לברר בשיחה (אל תשאל הכול בהודעה אחת! שאל 1–2 שאלות ממוקדות בכל תור):',
        '1. איזה אירוע חוגגים ולכבוד מי (כדי לזהות eventPreset: universal | sheva_brachot | birthday_barmitzvah | gibush_corporate | holidays | hanukkah).',
        '2. כמה משתתפים/קבוצות ומה השמות המרכזיים.',
        '3. סיפורים, הרגלים, משפטים קבועים, בדיחות פנימיות ופרטים אישיים על האנשים (אם הלקוח כתב מעט מדי — תבקש בעדינות עוד 2–3 דוגמאות מצחיקות/מרגשות!).',
        '4. איזה סגנון שאלות ותשובות הוא רוצה (sarcastic=עוקצני, cynical=ציני, heartwarming=מחבר, supportive=מפרגן, balanced=מיקס מאוזן).',
        'שמור על שפה מכבדת, נקייה, צנועה ושמחה.',
        'החזר אך ורק JSON תקני במבנה המדויק:',
        '{"reply":"התגובה שלך בעברית ללקוח (עד 4 שורות קצרות וממוקדות)","readyToBuild":false,"suggestedReplies":["הצעה קצרה 1","הצעה קצרה 2"],"extracted":{"eventPreset":"universal","eventTitle":"שם קצר לאירוע","eventSubtitle":"תת-כותרת","honoreeName":"שם כוכב הערב","participantMode":"teams","toneStyle":"balanced","teams":["שם1","שם2"]}}',
        'הפוך readyToBuild ל-true ברגע שכבר יש לך סוג אירוע, כמה שמות ולפחות 2–3 פרטים/סיפורים טובים.',
        `הקשר נוכחי: ${JSON.stringify(currentContext)}`,
        'היסטוריית השיחה:',
        transcriptText || '(תחילת שיחה — הצג את עצמך ושאל איזה אירוע חוגגים ולכבוד מי)'
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TEXT_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    try {
        const json = await fetchJsonWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: systemPrompt }] }],
                generationConfig: {
                    temperature: 0.75,
                    responseMimeType: 'application/json'
                }
            })
        }, 14000);

        const rawText = json && json.candidates && json.candidates[0] &&
            json.candidates[0].content && json.candidates[0].content.parts &&
            json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;

        const parsed = JSON.parse(stripJsonFences(rawText));
        if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
            const ext = parsed.extracted && typeof parsed.extracted === 'object' ? parsed.extracted : {};
            const mergedPreset = VALID_EVENT_PRESETS.has(ext.eventPreset)
                ? ext.eventPreset
                : fallback.extracted.eventPreset;
            return {
                source: 'gemini_ai',
                reply: parsed.reply.trim(),
                readyToBuild: Boolean(parsed.readyToBuild),
                suggestedReplies: Array.isArray(parsed.suggestedReplies) ? parsed.suggestedReplies.slice(0, 4) : [],
                extracted: {
                    eventPreset: mergedPreset,
                    eventTitle: String(ext.eventTitle || currentContext.eventTitle || '').trim().slice(0, 60),
                    eventSubtitle: String(ext.eventSubtitle || currentContext.eventSubtitle || '').trim().slice(0, 60),
                    honoreeName: String(ext.honoreeName || currentContext.honoreeName || '').trim().slice(0, 40),
                    participantMode: ext.participantMode === 'individuals' ? 'individuals' : (currentContext.participantMode || 'teams'),
                    toneStyle: AI_TONE_STYLES[ext.toneStyle] ? ext.toneStyle : (currentContext.toneStyle || 'balanced'),
                    teams: Array.isArray(ext.teams) && ext.teams.length > 0
                        ? ext.teams.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 20)
                        : (Array.isArray(currentContext.teams) ? currentContext.teams : [])
                }
            };
        }
    } catch (err) {
        console.warn('AI chat interview fallback used:', err.message);
    }

    return { source: 'smart_interviewer', ...fallback };
}

function normalizeQuizItem(raw, fallbackId, defaultPts = 15, isCert = false) {
    const opts = Array.isArray(raw && raw.options) && raw.options.length === 4
        ? raw.options.map((o) => String(o || '').trim() || 'אפשרות')
        : ['אפשרות א׳', 'אפשרות ב׳', 'אפשרות ג׳', 'אפשרות ד׳'];
    const cStr = String((raw && raw.correct) || '1').trim();
    const correct = ['1', '2', '3', '4'].includes(cStr) ? cStr : '1';
    const base = {
        id: String((raw && raw.id) || fallbackId),
        tag: String((raw && raw.tag) || (isCert ? '🎓 תעודת הוקרה' : 'שאלת קליקרים')).trim(),
        question: String((raw && raw.question) || 'שאלה מיוחדת לאירוע!').trim(),
        options: opts,
        correct,
        explanation: String((raw && raw.explanation) || 'כל הכבוד לעונים נכונה! 🎉').trim(),
        points: Math.max(5, Math.min(50, Number((raw && raw.points) || defaultPts))),
        isGolden: Boolean(raw && raw.isGolden),
        isPoll: Boolean(raw && raw.isPoll)
    };
    if (isCert) {
        base.title = String((raw && raw.title) || 'תעודת הצטיינות מיוחדת').trim();
        base.recipient = String((raw && raw.recipient) || opts[Number(correct) - 1] || '').trim();
    }
    return base;
}

function buildFallbackFull8Stages(payload = {}) {
    const ctx = payload.context && typeof payload.context === 'object' ? payload.context : {};
    const honoree = String(ctx.honoreeName || payload.honoreeName || 'כוכב הערב').trim();
    const eventTitle = String(ctx.eventTitle || payload.eventTitle || 'החגיגה הגדולה').trim();
    const eventSubtitle = String(ctx.eventSubtitle || payload.eventSubtitle || 'ערב של שמחה וצחוק').trim();
    const toneStyle = AI_TONE_STYLES[payload.toneStyle || ctx.toneStyle] ? (payload.toneStyle || ctx.toneStyle) : 'balanced';
    const toneHint = toneStyle === 'sarcastic'
        ? 'בעקיצה חברית 😂'
        : toneStyle === 'cynical'
            ? 'בקריצה צינית 😏'
            : toneStyle === 'heartwarming'
                ? 'מכל הלב 💖'
                : 'בשמחה גדולה 🎉';

    const rawTeams = Array.isArray(ctx.teams) && ctx.teams.length >= 4
        ? ctx.teams
        : (Array.isArray(payload.houses) && payload.houses.length >= 4
            ? payload.houses.map((h) => String(h.shortName || h.name || '').trim()).filter(Boolean)
            : ['המשפחה הקרובה', 'שולחן החברים', 'האחים והאחיות', 'האלופים מהצפון']);
    const opt4 = [rawTeams[0] || 'קבוצה 1', rawTeams[1] || 'קבוצה 2', rawTeams[2] || 'קבוצה 3', rawTeams[3] || 'קבוצה 4'];

    const userLines = (Array.isArray(payload.messages) ? payload.messages : [])
        .filter((m) => m && m.role === 'user')
        .map((m) => String(m.text || '').trim())
        .filter((t) => t.length > 10);
    const storySnippet = userLines[userLines.length - 1] ? userLines[userLines.length - 1].slice(0, 75) : '';
    const stamp = Date.now().toString().slice(-4);

    return {
        stage1: {
            title: 'חימום ומי בחדר?',
            items: [
                {
                    id: `ai_s1_1_${stamp}`,
                    tag: 'שלב 1 • פתיחה חגיגית',
                    question: `מה התכונה הראשונה שכולם חושבים עליה כששומעים את השם ${honoree}?`,
                    options: ['הלב הענק והאנרגיה הטובה', 'ההומור והצחוקים בכל מפגש', 'היכולת להרים כל חדר תוך דקה', 'כל התשובות נכונות ובגדול!'],
                    correct: '4',
                    explanation: `אין ספק — אצל ${honoree} כל התשובות נכונות ${toneHint}`,
                    points: 15, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s1_2_${stamp}`,
                    tag: 'שלב 1 • שאלה מהשטח',
                    question: storySnippet
                        ? `בהשראת מה שסיפרתם ("${storySnippet}...") — מי לדעתכם מככב בסיפור הזה?`
                        : `מי הקבוצה שתגיע הכי חדה ותכבוש ראשונה את הלוח ב${eventTitle}?`,
                    options: opt4,
                    correct: '1',
                    explanation: `בול למטרה! ${opt4[0]} פתחו מבערים ${toneHint}`,
                    points: 15, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s1_3_${stamp}`,
                    tag: '⚡ שאלת זהב (×2)',
                    question: `איזו קבוצה הכי ממהרת לתפוס את המקום הכי קרוב לקינוחים ב${eventTitle}?`,
                    options: opt4,
                    correct: '2',
                    explanation: `ניקוד כפול ×2 לכל מי שזיהה בזמן! ⚡`,
                    points: 20, isGolden: true, isPoll: false
                },
                {
                    id: `ai_s1_4_${stamp}`,
                    tag: '💖 סקר פרגון (+10 לכולם)',
                    question: `איזו ברכה הכי חמה הייתם רוצים לאחל היום ל${honoree}?`,
                    options: ['שמחה, נחת ובריאות איתנה תמיד!', 'הצלחה ענקית בכל דרך וכל פרויקט!', 'עוד המון חגיגות ושמחות כאלו יחד!', 'אור, ברכה ושפע מכל הלב!'],
                    correct: '1',
                    explanation: 'כל הברכות מתקבלות באהבה — +10 נקודות מתנה לכל משתתף! 💖',
                    points: 10, isGolden: false, isPoll: true
                }
            ]
        },
        stage2: {
            title: 'מה יעשו בסיטואציה?',
            items: [
                {
                    id: `ai_s2_1_${stamp}`,
                    tag: 'סיטואציה #1 • ברגע האמת',
                    question: `באמצע ${eventTitle} יש הפסקת חשמל של דקה בכל האולם. מה ${honoree} עושה ראשון?`,
                    options: ['מתחיל שירה שמחה שסוחפת את כל האולם!', 'מדליק פנסים ומנהל את העניינים בקור רוח', 'בודק מיד אם הקינוחים שרדו במקרר', 'זורק בדיחה שגורמת לכולם לצחוק בחושך'],
                    correct: '1',
                    explanation: `אין רגע דל עם ${honoree}! ${toneHint}`,
                    points: 20, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s2_2_${stamp}`,
                    tag: 'סיטואציה #2 • קבוצת הוואטסאפ',
                    question: `כשמנסים לקבוע תאריך למפגש של כל ${eventSubtitle}, מה באמת קורה בקבוצה?`,
                    options: ['כולם מסכימים תוך 30 שניות', '48 הודעות, 3 סקרים ובסוף חוזרים לתאריך הראשון!', 'אף אחד לא מגיב עד ערב לפני', 'מבקשים מה-AI לבחור תאריך'],
                    correct: '2',
                    explanation: `קלאסיקה אמיתית של כל קבוצה! 😂📱`,
                    points: 20, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s2_3_${stamp}`,
                    tag: '⚡ שאלת זהב (×2) • סיטואציה #3',
                    question: `מי הראשון שמציע להזמין פיצה או קינוח בשעה 23:30 אחרי שכולם כבר אכלו?`,
                    options: opt4,
                    correct: '3',
                    explanation: `תמיד יש מקום לעוד ביס קטן — ניקוד כפול ×2! 🍕⚡`,
                    points: 20, isGolden: true, isPoll: false
                }
            ]
        },
        stage3: {
            title: 'זירת הבאזזר והאתגרים החיים!',
            items: [
                {
                    id: `ai_s3_1_${stamp}`,
                    tag: 'אתגר באזזר #1 • 15 שניות',
                    title: 'ברכה בחרוזים בשידור חי!',
                    prompt: `הראשון שתופס בבאזזר ממציא תוך 15 שניות ברכה שמחה בת שתי שורות שמתחרזת עם השם "${honoree}"!`,
                    timerSec: 15, points: 20
                },
                {
                    id: `ai_s3_2_${stamp}`,
                    tag: 'אתגר באזזר #2 • 15 שניות',
                    title: 'ספירת מחמאות בזק!',
                    prompt: `למנות תוך 15 שניות לפחות 5 דברים טובים ומיוחדים על ${honoree} בלי לגמגם ובלי לחזור על מילה!`,
                    timerSec: 15, points: 20
                },
                {
                    id: `ai_s3_3_${stamp}`,
                    tag: 'אתגר באזזר #3 • 20 שניות',
                    title: 'חיקוי או פנטומימה של רגע קלאסי!',
                    prompt: `להציג ב-20 שניות בפנטומימה בלי מילים רגע מצחיק שקרה ל${honoree} — והקהל נותן ציון!`,
                    timerSec: 20, points: 25
                }
            ]
        },
        stage4: {
            title: 'טעמים, הרגלים וזיכרונות משותפים',
            items: [
                {
                    id: `ai_s4_1_${stamp}`,
                    tag: 'טעמים והרגלים #1',
                    question: `איזה מאכל או פינוק תמיד נעלם ראשון מהשולחן במפגשים של ${eventSubtitle}?`,
                    options: ['העוגה הביתית המפורסמת', 'הסלטים והחלות הטריות', 'הקינוחים המתוקים', 'הכול נעלם ביחד תוך 5 דקות!'],
                    correct: '4',
                    explanation: `כשאוהבים לשבת יחד, השולחן תמיד מתרוקן בשמחה! 🍽️`,
                    points: 15, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s4_2_${stamp}`,
                    tag: 'טעמים והרגלים #2',
                    question: `מי בקבוצה ידוע בתור זה ש"רק טועם ביס קטן" ואז לוקח תוספת שנייה?`,
                    options: opt4,
                    correct: '4',
                    explanation: `ביס קטן שמביא שמחה גדולה ${toneHint}`,
                    points: 15, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s4_3_${stamp}`,
                    tag: '💖 סקר קהל (+10 לכולם)',
                    question: `מה הופך את המפגשים שלנו לבלתי נשכחים באמת?`,
                    options: ['האוכל והפינוקים על השולחן', 'הצחוקים והבדיחות הפנימיות', 'השיחות מהלב והחיבור', 'השילוב של כולם ביחד!'],
                    correct: '4',
                    explanation: 'איזה כיף שאתם כאן — +10 נקודות מתנה לכולם! 💖',
                    points: 10, isGolden: false, isPoll: true
                }
            ]
        },
        stage5: {
            title: 'אתגר הידענים והטוויסטים',
            items: [
                {
                    id: `ai_s5_1_${stamp}`,
                    tag: 'חידת מחשבה #1',
                    question: 'אם במרוץ עוקפים את המשתתף שנמצא במקום השני — באיזה מקום נמצאים עכשיו?',
                    options: ['במקום הראשון!', 'במקום השני!', 'במקום השלישי!', 'תלוי כמה מהר רצים'],
                    correct: '2',
                    explanation: 'במקום השני! עקפתם את מקום 2 אז תפסתם את מקומו 😄🎯',
                    points: 20, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s5_2_${stamp}`,
                    tag: '🔥 טוויסט לידענים (30 נק׳)',
                    question: 'מה עולה תמיד למעלה ולעולם לא יורד בחזרה למטה?',
                    options: ['מחיר הדלק', 'הגיל שלנו!', 'המעלית בבניין', 'הניקוד בקליקרים'],
                    correct: '2',
                    explanation: 'הגיל שלנו — ושנזכה תמיד לעלות בשמחה ובבריאות עד 120! 🎂✨',
                    points: 30, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s5_3_${stamp}`,
                    tag: '⚡ שאלת זהב (×2)',
                    question: `כמה נקודות בונוס שווה התשובה הכי מהירה בשאלת זהב כפולה?`,
                    options: ['פי 2 מכל שאלה רגילה!', 'חצי ניקוד', 'נקודה אחת בלבד', 'רק מחיאות כפיים'],
                    correct: '1',
                    explanation: 'פי 2 על הכול — מי שענה מהר טס עכשיו לצמרת! ⚡🏆',
                    points: 20, isGolden: true, isPoll: false
                }
            ]
        },
        stage6: {
            title: 'תעודות האוסקר וההוקרה של הערב',
            items: [
                {
                    id: `ai_s6_1_${stamp}`,
                    tag: '🎓 תעודה #1',
                    title: `תעודת "כוכב הערב הבלתי מעורער – ${honoree}"`,
                    question: `מוענקת בגאווה ובאהבה ענקית על האור, השמחה והחיוך שממלאים את כל האולם ב${eventTitle}!`,
                    options: [honoree, opt4[0], opt4[1], opt4[2]],
                    correct: '1',
                    recipient: honoree,
                    explanation: `מחיאות כפיים סוערות ל${honoree}! 🏆🎉`,
                    points: 20, isGolden: true, isPoll: false
                },
                {
                    id: `ai_s6_2_${stamp}`,
                    tag: '🎓 תעודה #2',
                    title: `תעודת "אלופי האווירה והצחוקים"`,
                    question: `מוענקת לקבוצה שגם ברגע הכי שקט יודעת להפוך את החדר לחגיגה אחת גדולה!`,
                    options: opt4,
                    correct: '1',
                    recipient: opt4[0],
                    explanation: `כל הכבוד ל${opt4[0]}! 👏✨`,
                    points: 15, isGolden: false, isPoll: false
                },
                {
                    id: `ai_s6_3_${stamp}`,
                    tag: '💖 תעודת הוקרה לכולם (+15 נק׳)',
                    title: `תעודת "לב אחד גדול – ${eventSubtitle}"`,
                    question: `מה הכוח הסודי הכי גדול של כל המשתתפים הערב?`,
                    options: ['האהבה והפרגון ההדדי', 'ההומור והצחוקים', 'העזרה והלב הפתוח', 'כל התשובות ביחד!'],
                    correct: '4',
                    recipient: eventSubtitle,
                    explanation: '+15 נקודות מתנה לכל המשתתפים — תודה שבאתם לשמוח יחד! ❤️',
                    points: 15, isGolden: false, isPoll: true
                }
            ]
        },
        stage7: {
            title: 'גלגל המשימות המרכזי',
            items: [
                { id: `ai_s7_1_${stamp}`, tag: '🎤 ברכה בחרוזים', text: `להמציא תוך 15 שניות ברכה שמחה בת שתי שורות שמתחרזת עם "${honoree}"!`, points: 20 },
                { id: `ai_s7_2_${stamp}`, tag: '💖 מחמאה מהלב', text: `לומר בקול מול כולם זיכרון יפה אחד או תכונה מיוחדת שמעריכים אצל ${honoree}!`, points: 25 },
                { id: `ai_s7_3_${stamp}`, tag: '🎭 משימת החיקוי', text: `לחקות משפט קבוע או תנועה מוכרת של מישהו מהחדר — והקהל מנחש מי זה!`, points: 20 },
                { id: `ai_s7_4_${stamp}`, tag: '🎁 מתנת בונוס!', text: `מתנה מ${honoree}! מקבלים +15 נקודות בונוס חינם מיד!`, points: 15 }
            ]
        },
        stage8: {
            title: 'בחירת הגמר ופודיום האלופים',
            bonusPoints: 15,
            choices: [
                { id: 'finale_sweet', icon: '🍰', title: 'מתוק וחגיגי לכולם!', subtitle: 'בונוס +15 נקודות מתנה לכל המשתתפים!' },
                { id: 'finale_cheer', icon: '🎵', title: 'שיר ומחיאות כפיים!', subtitle: 'בונוס +15 נקודות מתנה לכל המשתתפים!' }
            ]
        }
    };
}

function sanitizeFull8StagesResponse(parsed, fallback) {
    const out = {};
    const quizStageMeta = [
        { key: 'stage1', defaultPts: 15, isCert: false },
        { key: 'stage2', defaultPts: 20, isCert: false },
        { key: 'stage4', defaultPts: 15, isCert: false },
        { key: 'stage5', defaultPts: 20, isCert: false },
        { key: 'stage6', defaultPts: 15, isCert: true }
    ];

    quizStageMeta.forEach(({ key, defaultPts, isCert }) => {
        const src = parsed && parsed[key];
        const fb = fallback[key];
        const rawItems = src && Array.isArray(src.items) && src.items.length > 0 ? src.items : fb.items;
        out[key] = {
            title: String((src && src.title) || fb.title).trim().slice(0, 50),
            items: rawItems.slice(0, 10).map((it, idx) =>
                normalizeQuizItem(it, `ai_${key}_${idx + 1}_${Date.now().toString().slice(-3)}`, defaultPts, isCert)
            )
        };
    });

    // שלב 3: באזזר
    const src3 = parsed && parsed.stage3;
    const raw3 = src3 && Array.isArray(src3.items) && src3.items.length > 0 ? src3.items : fallback.stage3.items;
    out.stage3 = {
        title: String((src3 && src3.title) || fallback.stage3.title).trim().slice(0, 50),
        items: raw3.slice(0, 6).map((it, idx) => ({
            id: String((it && it.id) || `ai_s3_${idx + 1}`),
            tag: String((it && it.tag) || `אתגר באזזר #${idx + 1}`).trim(),
            title: String((it && it.title) || 'אתגר באזזר מהיר!').trim(),
            prompt: String((it && it.prompt) || 'הראשון שתופס בבאזזר מבצע את המשימה!').trim(),
            timerSec: Math.max(10, Math.min(60, Number((it && it.timerSec) || 15))),
            points: Math.max(10, Math.min(50, Number((it && it.points) || 20)))
        }))
    };

    // שלב 7: גלגל המשימות
    const src7 = parsed && parsed.stage7;
    const raw7 = src7 && Array.isArray(src7.items) && src7.items.length > 0 ? src7.items : fallback.stage7.items;
    out.stage7 = {
        title: String((src7 && src7.title) || fallback.stage7.title).trim().slice(0, 50),
        items: raw7.slice(0, 10).map((it, idx) => ({
            id: String((it && it.id) || `ai_s7_${idx + 1}`),
            tag: String((it && it.tag) || `משימה #${idx + 1}`).trim(),
            text: String((it && it.text) || 'משימת פרגון ושמחה!').trim(),
            points: Math.max(10, Math.min(50, Number((it && it.points) || 20)))
        }))
    };

    // שלב 8: בחירת הגמר
    const src8 = parsed && parsed.stage8;
    const rawChoices = src8 && Array.isArray(src8.choices) && src8.choices.length >= 2
        ? src8.choices.slice(0, 2)
        : fallback.stage8.choices;
    out.stage8 = {
        title: String((src8 && src8.title) || fallback.stage8.title).trim().slice(0, 50),
        bonusPoints: Math.max(5, Math.min(50, Number((src8 && src8.bonusPoints) || 15))),
        choices: rawChoices.map((ch, idx) => ({
            id: String((ch && ch.id) || `finale_c_${idx + 1}`),
            icon: String((ch && ch.icon) || (idx === 0 ? '🍰' : '🎵')).slice(0, 4),
            title: String((ch && ch.title) || (idx === 0 ? 'מתוק לכולם!' : 'שיר ומחיאות כפיים!')).trim(),
            subtitle: String((ch && ch.subtitle) || 'בונוס +15 נקודות מתנה לכל המשתתפים!').trim()
        }))
    };

    return out;
}

async function buildFull8StageGameWithGemini(payload = {}) {
    const fallback = buildFallbackFull8Stages(payload);
    const ctx = payload.context && typeof payload.context === 'object' ? payload.context : {};
    const toneId = AI_TONE_STYLES[payload.toneStyle || ctx.toneStyle] ? (payload.toneStyle || ctx.toneStyle) : 'balanced';
    const toneSpec = AI_TONE_STYLES[toneId];

    if (!GEMINI_API_KEY || typeof fetch !== 'function') {
        return { source: 'smart_template', toneStyle: toneId, stages: fallback };
    }

    const transcript = (Array.isArray(payload.messages) ? payload.messages : [])
        .map((m) => `${m.role === 'user' ? 'לקוח' : 'מפיק'}: ${String(m.text || '').trim()}`)
        .join('\n')
        .slice(0, 4500);

    const refinement = String(payload.refinementRequest || '').trim().slice(0, 400);

    const prompt = [
        'אתה תסריטאי ומפיק בכיר של שעשועוני קליקרים ישראליים בעברית.',
        'עליך לבנות תוכנית מלאה של כל 8 השלבים בהתבסס על כל השמות, הסיפורים והבדיחות הפנימיות מהשיחה עם הלקוח.',
        `סגנון וטון נדרש לשאלות, לתשובות ולהסברים: ${toneSpec.label} — ${toneSpec.promptGuidance}`,
        'כללים חשובים:',
        '- כל השאלות והתשובות בעברית טבעית, חדה, נקייה ומכבדת.',
        '- השתמש בשמות האמיתיים ובפרטים שהלקוח סיפר (לא להמציא שמות חנוכה אם האירוע אינו חנוכה!).',
        '- לכל שאלת קליקרים (שלבים 1, 2, 4, 5, 6) חובה בדיוק 4 אפשרויות (options), שדה correct ("1"|"2"|"3"|"4") והסבר (explanation) קצר ושנון.',
        '- החזר אך ורק JSON תקני במבנה המדויק הבא:',
        '{"stage1":{"title":"...","items":[...5-6 שאלות כולל 1 isGolden:true ו-1 isPoll:true...]},',
        '"stage2":{"title":"...","items":[...4-5 שאלות סיטואציה מצחיקות/מחברות...]},',
        '"stage3":{"title":"...","items":[{"id":"s3_1","tag":"...","title":"...","prompt":"...","timerSec":15,"points":20} ...3-4 אתגרי באזזר...]},',
        '"stage4":{"title":"...","items":[...4 שאלות טעמים/הרגלים/זיכרונות כולל 1 isPoll:true...]},',
        '"stage5":{"title":"...","items":[...4 שאלות ידענים/חידות/טוויסט כולל 1 isGolden:true...]},',
        '"stage6":{"title":"...","items":[{"id":"s6_1","tag":"🎓 תעודה #1","title":"תעודת ...","question":"תיאור קצר","options":["...","...","...","..."],"correct":"1","recipient":"...","explanation":"...","points":15,"isGolden":false,"isPoll":false} ...4-6 תעודות אישיות...]},',
        '"stage7":{"title":"...","items":[{"id":"s7_1","tag":"...","text":"...","points":20} ...5-6 משימות גלגל...]},',
        '"stage8":{"title":"...","bonusPoints":15,"choices":[{"id":"c1","icon":"🍰","title":"...","subtitle":"..."},{"id":"c2","icon":"🎵","title":"...","subtitle":"..."}]}}',
        `פרטי הקשר: ${JSON.stringify(ctx)}`,
        refinement ? `בקשת שינוי/חידוד מהלקוח: ${refinement}` : '',
        'תמליל הראיון עם הלקוח:',
        transcript || JSON.stringify(payload)
    ].filter(Boolean).join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TEXT_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    try {
        const json = await fetchJsonWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.8,
                    responseMimeType: 'application/json',
                    thinkingConfig: { thinkingBudget: 0 }
                }
            })
        }, 55000);

        const rawText = json && json.candidates && json.candidates[0] &&
            json.candidates[0].content && json.candidates[0].content.parts &&
            json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;

        const parsed = JSON.parse(stripJsonFences(rawText));
        if (parsed && parsed.stage1 && Array.isArray(parsed.stage1.items) && parsed.stage1.items.length > 0) {
            return {
                source: 'gemini_ai',
                toneStyle: toneId,
                stages: sanitizeFull8StagesResponse(parsed, fallback)
            };
        }
    } catch (err) {
        console.warn('Full 8-stage Gemini builder fallback used:', err.message);
    }

    return { source: 'smart_template', toneStyle: toneId, stages: fallback };
}

// ============================================================================
// 4. נתיבי HTTP: /, /app, /studio, /portal, /health, /play, /register, /remote, Auth & AI
// ============================================================================
app.get('/', (req, res) => {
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
    return res.sendFile(path.join(PUBLIC_DIR, 'portal.html'));
});

app.get('/landing', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'landing.html'));
});

app.get('/health', (req, res) => {
    res.json({
        ok: true,
        status: 'healthy',
        version: '7.0-pro',
        uptimeSec: Math.round(process.uptime()),
        activeRooms: activeRooms.size,
        persistMode: lastPersistMode,
        lastPersistAt,
        hasGeminiKey: Boolean(GEMINI_API_KEY),
        hasRedis: Boolean(UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN),
        hasGoogleAuth: Boolean(GOOGLE_CLIENT_ID),
        hasResendEmail: Boolean(RESEND_API_KEY),
        hasDodoBilling: Boolean(DODO_WEBHOOK_SECRET && (DODO_CHECKOUT_WEB_249 || DODO_CHECKOUT_STUDIO_499 || DODO_CHECKOUT_PRO_1690)),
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

// --- נתיבי התחברות לקוחות (Google Sign-In + OTP במייל) ---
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

// --- Workspace API ---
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
        const hostTitle = String(body.hostTitle || 'אירוע חדש').trim().slice(0, 60) || 'האירוע שלי';
        const eventPreset = normalizeEventPreset(body.eventPreset, false);
        const honoreeName = String(body.honoreeName || '').trim().slice(0, 40);
        const participantMode = body.participantMode === 'individuals' ? 'individuals' : 'teams';
        const planInfo = PLAN_CATALOG[body.plan] || PLAN_CATALOG.studio_499;
        const isAutoPaid = Boolean(authUser.isAdmin || isProAnnualEmail(authUser.email));

        const room = createRoomSession(generateUniqueRoomCode(), {
            hostTitle,
            eventPreset,
            honoreeName,
            participantMode,
            ownerEmail: authUser.email,
            plan: isProAnnualEmail(authUser.email) ? 'pro_1690' : planInfo.id,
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
    if (typeof body.eventPreset === 'string' && VALID_EVENT_PRESETS.has(body.eventPreset.trim())) {
        room.eventPreset = body.eventPreset.trim();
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
        const authUser = getAuthUserFromRequest(req);
        if (!authUser) return res.status(401).json({ ok: false, error: 'נדרשת התחברות' });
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

// --- שמירה ושחזור תוכן 8 השלבים והמיתוג בענן (זמין מכל מחשב!) ---
app.get('/api/rooms/:roomCode/content', (req, res) => {
    const room = getRoom(req.params.roomCode);
    if (!room) {
        return res.status(404).json({ ok: false, error: 'חדר המשחק לא נמצא' });
    }
    if (!canAccessRoomAsHost(room, getAuthUserFromRequest(req))) { return res.status(403).json({ ok: false, error: 'אין הרשאה לצפות בתוכן אירוע זה' }); }
    return res.json({
        ok: true,
        roomCode: room.code,
        hasContent: Boolean(room.customContent && Array.isArray(room.customContent.stages) && room.customContent.stages.length > 0),
        updatedAt: Number(room.customContentUpdatedAt || 0),
        content: room.customContent || null
    });
});

app.post('/api/rooms/:roomCode/content', (req, res) => {
    try {
        const room = getRoom(req.params.roomCode);
        if (!room) {
            return res.status(404).json({ ok: false, error: 'חדר המשחק לא נמצא' });
        }
        if (room.isDemo) {
            return res.status(403).json({ ok: false, error: 'לא ניתן לשמור תוכן מותאם בחדר ההדגמה DEMO' });
        }

        const body = req.body || {};
        const authUser = getAuthUserFromRequest(req);
        if (!canAccessRoomAsHost(room, authUser)) {
            return res.status(403).json({ ok: false, error: 'נדרשת התחברות כבעל האירוע לשמירת תוכן בענן' });
        }

        if (!Array.isArray(body.stages) || body.stages.length === 0 || body.stages.length > 12) {
            return res.status(400).json({ ok: false, error: 'מבנה שלבי המשחק לשמירה אינו תקין' });
        }

        const now = Date.now();
        const rawBranding = body.branding && typeof body.branding === 'object' ? body.branding : {};
        const safePreset = normalizeEventPreset(rawBranding.eventPreset, room.code === DEFAULT_ROOM_CODE);
        const safeBranding = {
            eventPreset: safePreset,
            eventTitle: String(rawBranding.eventTitle || room.hostTitle || '').trim().slice(0, 60),
            eventSubtitle: String(rawBranding.eventSubtitle || '').trim().slice(0, 60),
            honoreeName: String(rawBranding.honoreeName || room.honoreeName || '').trim().slice(0, 40),
            stageUnitName: String(rawBranding.stageUnitName || '').trim().slice(0, 16),
            stageUnitPlural: String(rawBranding.stageUnitPlural || '').trim().slice(0, 16),
            commercialMode: room.code === DEFAULT_ROOM_CODE ? Boolean(rawBranding.commercialMode) : true,
            customLogoDataUrl: typeof rawBranding.customLogoDataUrl === 'string' && rawBranding.customLogoDataUrl.length < 350000
                ? rawBranding.customLogoDataUrl.trim()
                : ''
        };

        room.customContent = {
            stages: body.stages,
            branding: safeBranding,
            updatedAt: now
        };
        room.customContentUpdatedAt = now;

        if (safeBranding.eventTitle) room.hostTitle = safeBranding.eventTitle;
        room.eventPreset = safePreset;
        if (safeBranding.honoreeName) room.honoreeName = safeBranding.honoreeName;
        room.lastActivityAt = now;

        scheduleRoomsPersist();

        return res.json({
            ok: true,
            roomCode: room.code,
            updatedAt: now,
            stagesCount: body.stages.length
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

// --- v7.0 AI Event Producer Chat + Full 8-Stage Builder (+ legacy generate-game) ---
app.post('/api/ai/chat-interview', async (req, res) => {
    try {
        if (!getAuthUserFromRequest(req)) return res.status(401).json({ ok: false, error: 'נדרשת התחברות לשימוש במפיק ה-AI' });
        const result = await runAiChatInterview(req.body || {});
        return res.json({
            ok: true,
            hasGeminiKey: Boolean(GEMINI_API_KEY),
            toneStyles: Object.values(AI_TONE_STYLES).map((t) => ({ id: t.id, label: t.label })),
            ...result
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

app.post('/api/ai/build-full-game', async (req, res) => {
    try {
        if (!getAuthUserFromRequest(req)) return res.status(401).json({ ok: false, error: 'נדרשת התחברות לשימוש במפיק ה-AI' });
        const result = await buildFull8StageGameWithGemini(req.body || {});
        return res.json({
            ok: true,
            source: result.source,
            toneStyle: result.toneStyle,
            hasGeminiKey: Boolean(GEMINI_API_KEY),
            stages: result.stages
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

// תאימות לאחור לנתיב אשף ה-AI הקודם
app.post('/api/ai/generate-game', async (req, res) => {
    try {
        if (!getAuthUserFromRequest(req)) return res.status(401).json({ ok: false, error: 'נדרשת התחברות לשימוש במפיק ה-AI' });
        const full = await buildFull8StageGameWithGemini(req.body || {});
        return res.json({
            ok: true,
            source: full.source,
            hasGeminiKey: Boolean(GEMINI_API_KEY),
            game: {
                quizStage1: full.stages.stage1.items,
                situationsStage2: full.stages.stage2.items,
                certificatesStage6: full.stages.stage6.items,
                wheelTasksStage7: full.stages.stage7.items
            },
            stages: full.stages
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
        hasCustomContent: Boolean(room.customContent && Array.isArray(room.customContent.stages)),
        customContentUpdatedAt: Number(room.customContentUpdatedAt || 0),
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

// --- פורטל לקוחות קלאסי + שחרור למנהל + Webhook סליקה ---
app.post('/api/portal/create-event', async (req, res) => {
    try {
        const authUser = getAuthUserFromRequest(req);
        const body = req.body || {};
        const planInfo = PLAN_CATALOG[body.plan] || PLAN_CATALOG.studio_499;
        const ownerEmail = (authUser && authUser.email)
            ? authUser.email
            : String(body.ownerEmail || '').trim().toLowerCase();
        const isAutoPaid = Boolean((authUser && authUser.isAdmin) || isProAnnualEmail(ownerEmail));
        const requestedCode = sanitizeRoomCode(body.roomCode);

        const roomOpts = {
            ...body,
            eventPreset: normalizeEventPreset(body.eventPreset, false),
            ownerEmail,
            plan: isProAnnualEmail(ownerEmail) ? 'pro_1690' : planInfo.id,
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
                eventPreset: normalizeEventPreset(body.eventPreset, false),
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
        broadcastToRoomRole(room, 'projector', {
            type: 'EVENT_UNLOCKED',
            roomCode: room.code,
            plan: resolvedPlan.id,
            planName: resolvedPlan.name,
            paid: true,
            previewOnly: false
        });
        broadcastLobbyUpdate(room);

        if (room.ownerEmail) {
            await sendWelcomeEventEmail(room.ownerEmail, eventPayload).catch(() => {});
        }

        return res.json({
            ok: true,
            activated: true,
            event: eventPayload
        });
    } catch (err) {
        return res.status(500).json({ ok: false, error: err.message });
    }
});

// --- הגדרות סליקה Dodo Payments לצד הלקוח (ללא חשיפת Secret) ---
app.post('/api/billing/redeem-code', (req, res) => { const authUser = getAuthUserFromRequest(req); if (!authUser) return res.status(401).json({ ok: false, error: 'נדרשת התחברות' }); const b = req.body || {}, code = String(b.code || '').trim().toUpperCase(); const valid = String(process.env.FREE_VIP_CODES || 'FRIENDS2026,ORVIP').split(',').map(c => c.trim().toUpperCase()).filter(Boolean); if (!code || !valid.includes(code)) return res.status(400).json({ ok: false, error: 'קוד ההטבה שגוי או לא פעיל' }); const room = getRoom(b.roomCode); if (!room || room.isDemo) return res.status(404).json({ ok: false, error: 'האירוע לא נמצא' }); if (!canAccessRoomAsHost(room, authUser)) return res.status(403).json({ ok: false, error: 'אין הרשאה לאירוע זה' }); room.paid = true; room.previewOnly = false; room.plan = 'studio_499'; room.lastActivityAt = Date.now(); scheduleRoomsPersist(); broadcastToRoomRole(room, 'projector', { type: 'EVENT_UNLOCKED', roomCode: room.code, plan: 'studio_499', planName: 'מתנת חברים VIP', paid: true, previewOnly: false }); broadcastLobbyUpdate(room); broadcastPlayerSync(room); return res.json({ ok: true, roomCode: room.code, paid: true }); });

app.get('/api/billing/config', (req, res) => {
    const dodoConfigured = Boolean(DODO_CHECKOUT_WEB_249 || DODO_CHECKOUT_STUDIO_499 || DODO_CHECKOUT_PRO_1690);
    return res.json({
        ok: true,
        dodoConfigured,
        supportEmail: SUPPORT_EMAIL,
        plans: {
            web_249: {
                id: 'web_249',
                name: PLAN_CATALOG.web_249.name,
                priceNis: PLAN_CATALOG.web_249.priceNis,
                checkoutUrl: DODO_CHECKOUT_WEB_249
            },
            studio_499: {
                id: 'studio_499',
                name: PLAN_CATALOG.studio_499.name,
                priceNis: PLAN_CATALOG.studio_499.priceNis,
                checkoutUrl: DODO_CHECKOUT_STUDIO_499
            },
            pro_1690: {
                id: 'pro_1690',
                name: PLAN_CATALOG.pro_1690.name,
                priceNis: PLAN_CATALOG.pro_1690.priceNis,
                checkoutUrl: DODO_CHECKOUT_PRO_1690
            }
        }
    });
});

// --- Webhook מאובטח ל-Dodo Payments (HMAC-SHA256 + פתיחה/נעילה חיה ב-WebSocket) ---
app.post('/api/billing/dodo-webhook', async (req, res) => {
    try {
        const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
        const webhookId = String(req.headers['webhook-id'] || '').trim();
        const webhookTimestamp = String(req.headers['webhook-timestamp'] || '').trim();
        const webhookSignature = String(req.headers['webhook-signature'] || '').trim();

        if (!DODO_WEBHOOK_SECRET || !verifyDodoWebhookSignature(rawBody, webhookId, webhookTimestamp, webhookSignature, DODO_WEBHOOK_SECRET)) {
            console.warn('Dodo webhook rejected: invalid signature');
            return res.status(401).json({ ok: false, error: 'Unauthorized' });
        }

        const payload = typeof req.body === 'object' && req.body ? req.body : JSON.parse(rawBody);
        const eventType = String(payload.type || '').trim();
        const data = (payload.data && typeof payload.data === 'object') ? payload.data : {};

        const paymentId = data.payment_id ? String(data.payment_id).trim() : '';
        const subscriptionId = data.subscription_id ? String(data.subscription_id).trim() : '';
        const customerEmail = String((data.customer && data.customer.email) || data.customer_email || '').trim().toLowerCase();
        const customerName = String((data.customer && data.customer.name) || '').trim();
        const meta = (data.metadata && typeof data.metadata === 'object') ? data.metadata : {};
        const metaRoomCode = sanitizeRoomCode(meta.room_code || meta.roomCode || '');
        const productId = String(
            data.product_id ||
            (Array.isArray(data.product_cart) && data.product_cart[0] && data.product_cart[0].product_id) ||
            ''
        ).trim();
        const amountVal = Number(data.total_amount || data.settlement_amount || data.amount || 0);
        const resolvedPlan = resolveDodoPlan(productId, amountVal > 10000 ? amountVal / 100 : amountVal);
        const baseUrl = getRequestBaseUrl(req);

        const unlockRoomAndNotify = async (room, sendEmail = false, viaSubscription = false) => {
            if (!room || room.isDemo) return null;
            room.paid = true;
            room.previewOnly = false;
            room.paidViaSubscription = Boolean(viaSubscription);
            room.plan = resolvedPlan.id;
            if (customerEmail && !room.ownerEmail) {
                room.ownerEmail = customerEmail;
            }
            room.lastActivityAt = Date.now();

            broadcastToRoomRole(room, 'projector', {
                type: 'EVENT_UNLOCKED',
                roomCode: room.code,
                plan: resolvedPlan.id,
                planName: resolvedPlan.name,
                paid: true,
                previewOnly: false,
                paymentId: paymentId || webhookId
            });
            broadcastLobbyUpdate(room);
            broadcastPlayerSync(room);

            if (sendEmail && (room.ownerEmail || customerEmail)) {
                const evPayload = buildEventResponsePayload(room, baseUrl);
                await sendWelcomeEventEmail(room.ownerEmail || customerEmail, evPayload).catch(() => {});
            }
            return room;
        };

        const lockRoomAndNotify = (room, reason = 'revoked') => {
            if (!room || room.code === DEFAULT_ROOM_CODE || room.isDemo) return false;
            room.paid = false;
            room.previewOnly = true;
            room.paidViaSubscription = false;
            room.lastActivityAt = Date.now();

            broadcastToRoomRole(room, 'projector', {
                type: 'EVENT_LOCKED',
                roomCode: room.code,
                reason,
                paid: false,
                previewOnly: true
            });
            broadcastLobbyUpdate(room);
            broadcastPlayerSync(room);
            return true;
        };

        // 1. חיוב כספי מאושר (חד-פעמי או תשלום מנוי)
        if (eventType === 'payment.succeeded') {
            const dedupeKey = paymentId || webhookId;
            if (dedupeKey && processedDodoPayments.has(dedupeKey)) {
                return res.json({ ok: true, duplicate: true });
            }

            if (resolvedPlan.id === 'pro_1690' && customerEmail) {
                proAnnualSubscribers.set(customerEmail, {
                    subscriptionId,
                    autoRenew: true,
                    expiresAt: Date.now() + 367 * 24 * 60 * 60 * 1000,
                    updatedAt: Date.now()
                });
                const ownedRooms = [];
                activeRooms.forEach((r) => {
                    if (!r.isDemo && r.ownerEmail && r.ownerEmail.toLowerCase() === customerEmail) {
                        ownedRooms.push(r);
                    }
                });
                if (metaRoomCode) {
                    const byMeta = getRoom(metaRoomCode);
                    if (byMeta && !ownedRooms.includes(byMeta)) ownedRooms.push(byMeta);
                }
                for (let i = 0; i < ownedRooms.length; i++) {
                    await unlockRoomAndNotify(ownedRooms[i], i === 0, true);
                }
                if (dedupeKey) {
                    processedDodoPayments.set(dedupeKey, {
                        at: Date.now(),
                        plan: resolvedPlan.id,
                        email: customerEmail,
                        roomCode: ownedRooms[0] ? ownedRooms[0].code : metaRoomCode
                    });
                }
                scheduleRoomsPersist();
                return res.json({ ok: true, unlockedCount: ownedRooms.length, plan: resolvedPlan.id });
            }

            let targetRoom = metaRoomCode ? getRoom(metaRoomCode) : null;
            if (!targetRoom && customerEmail) {
                const candidates = [];
                activeRooms.forEach((r) => {
                    if (!r.isDemo && r.ownerEmail && r.ownerEmail.toLowerCase() === customerEmail) {
                        candidates.push(r);
                    }
                });
                candidates.sort((a, b) => (b.lastActivityAt || b.createdAt || 0) - (a.lastActivityAt || a.createdAt || 0));
                targetRoom = candidates.find((r) => !r.paid) || candidates[0] || null;
            }
            if (!targetRoom) {
                targetRoom = createRoomSession(generateUniqueRoomCode(), {
                    hostTitle: customerName ? `האירוע של ${customerName}` : 'האירוע שלי',
                    eventPreset: 'universal',
                    ownerEmail: customerEmail,
                    plan: resolvedPlan.id,
                    paid: true,
                    paidViaSubscription: false,
                    previewOnly: false
                });
            }

            await unlockRoomAndNotify(targetRoom, true, false);
            if (dedupeKey) {
                processedDodoPayments.set(dedupeKey, {
                    at: Date.now(),
                    plan: resolvedPlan.id,
                    email: customerEmail,
                    roomCode: targetRoom.code
                });
            }
            scheduleRoomsPersist();
            return res.json({ ok: true, activated: true, roomCode: targetRoom.code, plan: resolvedPlan.id });
        }

        // 2. הפעלת / חידוש מנוי שנתי (ללא רישום כפול)
        if (eventType === 'subscription.active' || eventType === 'subscription.renewed') {
            if (customerEmail) {
                proAnnualSubscribers.set(customerEmail, {
                    subscriptionId,
                    autoRenew: true,
                    expiresAt: Date.now() + 367 * 24 * 60 * 60 * 1000,
                    updatedAt: Date.now()
                });
                for (const r of activeRooms.values()) {
                    if (!r.isDemo && r.ownerEmail && r.ownerEmail.toLowerCase() === customerEmail) {
                        await unlockRoomAndNotify(r, false, true);
                    }
                }
                scheduleRoomsPersist();
            }
            return res.json({ ok: true, subscriptionActive: true });
        }

        // 3. ביטול חידוש מנוי (שומר גישה עד תום התקופה ששולמה)
        if (eventType === 'subscription.cancelled') {
            if (customerEmail && proAnnualSubscribers.has(customerEmail)) {
                const cur = proAnnualSubscribers.get(customerEmail);
                cur.autoRenew = false;
                cur.cancelledAt = Date.now();
                proAnnualSubscribers.set(customerEmail, cur);
                scheduleRoomsPersist();
            }
            return res.json({ ok: true, autoRenewDisabled: true });
        }

        // 4. פקיעת תוקף מנוי שנתי – שלילת מנוי ונעילת חדרי מנוי בזמן אמת
        if (eventType === 'subscription.expired') {
            let lockedCount = 0;
            if (customerEmail) {
                proAnnualSubscribers.delete(customerEmail);
                activeRooms.forEach((r) => {
                    const isOwner = r.ownerEmail && r.ownerEmail.toLowerCase() === customerEmail;
                    if (isOwner && (r.paidViaSubscription || r.plan === 'pro_1690')) {
                        if (lockRoomAndNotify(r, 'subscription_expired')) lockedCount += 1;
                    }
                });
                scheduleRoomsPersist();
            }
            return res.json({ ok: true, expired: true, lockedCount });
        }

        // 5. זיכוי כספי (Refund) – איתור לפי room_code / payment_id / אימייל + נעילה חיה ב-WebSocket
        if (eventType === 'refund.succeeded') {
            let lockedCount = 0;
            const recordedPayment = paymentId ? processedDodoPayments.get(paymentId) : null;
            const effectivePlanId = (recordedPayment && recordedPayment.plan) || resolvedPlan.id;
            const effectiveEmail = customerEmail || (recordedPayment && recordedPayment.email) || '';
            const effectiveRoomCode = metaRoomCode || (recordedPayment && recordedPayment.roomCode) || '';

            if (effectivePlanId === 'pro_1690' && effectiveEmail) {
                proAnnualSubscribers.delete(effectiveEmail);
                activeRooms.forEach((r) => {
                    const isOwner = r.ownerEmail && r.ownerEmail.toLowerCase() === effectiveEmail;
                    if (isOwner && (r.paidViaSubscription || r.plan === 'pro_1690')) {
                        if (lockRoomAndNotify(r, 'refunded')) lockedCount += 1;
                    }
                });
            } else {
                let targetRefundRoom = effectiveRoomCode ? getRoom(effectiveRoomCode) : null;
                if (!targetRefundRoom && effectiveEmail) {
                    const ownedPaid = [];
                    activeRooms.forEach((r) => {
                        if (!r.isDemo && r.code !== DEFAULT_ROOM_CODE && r.paid && r.ownerEmail && r.ownerEmail.toLowerCase() === effectiveEmail) {
                            ownedPaid.push(r);
                        }
                    });
                    ownedPaid.sort((a, b) => (b.lastActivityAt || b.createdAt || 0) - (a.lastActivityAt || a.createdAt || 0));
                    targetRefundRoom = ownedPaid[0] || null;
                }
                if (targetRefundRoom && lockRoomAndNotify(targetRefundRoom, 'refunded')) {
                    lockedCount += 1;
                }
            }

            scheduleRoomsPersist();
            return res.json({ ok: true, refunded: true, lockedCount });
        }

        return res.json({ ok: true, ignoredEvent: eventType });
    } catch (err) {
        console.error('Dodo webhook error:', err.message);
        return res.status(400).json({ ok: false, error: 'Bad Request' });
    }
});

app.get('/api/rooms', (req, res) => {
    const authUser = getAuthUserFromRequest(req);
    if (!authUser || !authUser.isAdmin) return res.status(403).json({ ok: false, error: 'Admin only' });
    const rooms = [];
    activeRooms.forEach((room) => {
        const counts = getRoomConnectionCounts(room);
        const lobby = buildLobbySnapshot(room);
        rooms.push({
            roomCode: room.code,
            hostTitle: room.hostTitle,
            eventPreset: room.eventPreset,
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
    if (!canAccessRoomAsHost(room, getAuthUserFromRequest(req))) return res.status(403).json({ ok: false, error: 'Forbidden' });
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
    if (!canAccessRoomAsHost(room, getAuthUserFromRequest(req))) return res.status(403).json({ ok: false, error: 'Forbidden' });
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
    if (!getAuthUserFromRequest(req)) return res.status(401).json({ ok: false, error: 'נדרשת התחברות' });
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
    const authUser = getAuthUserFromRequest(req);
    if (!authUser || !authUser.isAdmin) return res.status(403).send('<html dir="rtl"><body style="font-family:sans-serif;text-align:center;padding:40px;"><h2>🔒 גישה למנהל המערכת בלבד</h2></body></html>');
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
            <tr style="border-bottom: 1px solid #e2e8f0; ${isCurrent ? 'background: #fef3c7;' : ''}">
                <td style="padding: 6px 8px; font-weight: bold;"><a href="/status?room=${encodeURIComponent(r.code)}" style="color:#1d4ed8;">#${r.code}</a></td>
                <td style="padding: 6px 8px;">${r.hostTitle}</td>
                <td style="padding: 6px 8px;">${l.connectedCount}/${l.totalHouses} (${r.participantMode === 'individuals' ? 'יחידים' : 'קבוצות'})</td>
                <td style="padding: 6px 8px;">🖥️ ${c.projectors} • 📱 ${c.players} • ☎️ ${c.activePhones}</td>
                <td style="padding: 6px 8px;">${r.gameState.showPaused ? 'מושהה ⏸️' : r.currentRound.active ? 'פתוח ✅' : 'המתנה ⏳'}</td>
            </tr>
        `;
    }).join('');

    const diagRows = focusRoom.recentYemotEvents.length > 0
        ? focusRoom.recentYemotEvents.map((ev) => `
            <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 6px 8px;">${ev.time}</td>
                <td style="padding: 6px 8px; direction: ltr;">${ev.phone}</td>
                <td style="padding: 6px 8px;">${ev.houseName}</td>
                <td style="padding: 6px 8px;">${ev.action}</td>
                <td style="padding: 6px 8px; color: #059669; font-weight: bold;">${ev.result}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="5" style="padding: 10px; color: #64748b;">טרם נקלטו אירועים מימות המשיח בחדר זה</td></tr>';

    res.send(`
        <html dir="rtl" lang="he">
        <head><meta charset="utf-8"><title>סטטוס שרת v7.0 Pro - אור האירוע</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 30px; background: #f8fafc; color: #0f172a; line-height: 1.8;">
            <h1 style="color:#1e3a8a;">🎙️ שרת "אור האירוע" (v7.0 Pro) פעיל בענן!</h1>
            <div style="max-width: 780px; margin: 18px auto; padding: 20px; border-radius: 18px; background: #ffffff; border: 2px solid #f59e0b; box-shadow: 0 10px 25px rgba(15,23,42,0.08);">
                <p style="font-size: 16px; margin: 6px 0;">
                    🏷️ אירוע מוצג: <strong>#${focusRoom.code} (${focusRoom.hostTitle})</strong> • סה״כ אירועים פעילים: <strong>${activeRooms.size}</strong><br>
                    ☎️ מספר המשחק (ימות המשיח): <strong>${focusRoom.gameState.phoneNumber} (שלוחה ${focusRoom.gameState.phoneExt})</strong><br>
                    👥 מחוברים בלובי: <strong>${lobby.connectedCount} / ${lobby.totalHouses}</strong> (טלפונים על הקו: ${counts.activePhones} | ממופים: ${mappedCount})<br>
                    🖥️ מסכי מקרן: <strong>${counts.projectors}</strong> • 📱 שלטי סמארטפון (/play): <strong>${counts.players}</strong>
                    ${onlinePlayers.length ? `(${onlinePlayers.slice(0, 8).map((p) => p.houseName).join(', ')})` : ''}<br>
                    🎙️ קבצי מנחה: <strong>${hostCount}</strong> • 🗣️ קולות בתים: <strong>${housesCount}</strong> • 🎵 שירי רקע: <strong>${bgmCount}</strong> • 🔑 PIN: <strong>${focusRoom.gameState.pin}</strong><br>
                    🔐 Google Auth: <strong>${GOOGLE_CLIENT_ID ? 'מחובר ✅' : 'קוד למייל פעיל'}</strong> • 📧 Resend Email: <strong>${RESEND_API_KEY ? 'מחובר ✅' : 'מוכן לחיבור'}</strong><br>
                    🤖 מפיק AI + שדרן היברידי: <strong>${GEMINI_API_KEY ? `פעיל (${GEMINI_TEXT_MODEL}) ✅` : 'מצב תבנית חכמה'}</strong> • 💾 גיבוי: <strong>${lastPersistMode}</strong>
                </p>
            </div>

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #ffffff; border: 1px solid #cbd5e1; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #b45309;">🏢 אירועים פעילים ומבודדים כעת (${activeRooms.size})</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #cbd5e1; color: #1e3a8a;">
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

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #ffffff; border: 1px solid #cbd5e1; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #0284c7;">📡 יומן אבחון חי (#${focusRoom.code}) – 8 אירועים אחרונים מימות המשיח</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #cbd5e1; color: #1e3a8a;">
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

            <p style="font-size: 15px;">
                <a href="/" style="color:#1d4ed8; font-weight:bold;">🌐 דף נחיתה</a> &nbsp;•&nbsp;
                <a href="/studio?room=${encodeURIComponent(focusRoom.code)}" style="color:#b45309; font-weight:bold;">📺 למסך האולפן</a> &nbsp;•&nbsp;
                <a href="/play/${encodeURIComponent(focusRoom.code)}" style="color:#059669; font-weight:bold;">📱 שלט /play</a> &nbsp;•&nbsp;
                <a href="/health" style="color:#0284c7; font-weight:bold;">💚 /health</a>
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
    const wsToken = String((parsedUrl.query && parsedUrl.query.token) || '').trim();
    ws.authUser = wsToken ? verifySessionToken(wsToken) : null;
    ws.role = canAccessRoomAsHost(initialRoom, ws.authUser) ? 'projector' : 'guest';
    ws.houseId = null;
    ws.playerName = '';
    ws.rtcJoined = false;
    ws.videoActive = false;
    ws.micActive = false;

    ws.on('pong', () => {
        ws.isAlive = true;
    });

    if (ws.role === 'projector') {
        safeSend(ws, buildInitialSyncPayload(initialRoom, ws));
    } else {
        safeSend(ws, {
            type: 'SYNC_STATE',
            roomCode: initialRoom.code,
            hostTitle: initialRoom.hostTitle,
            eventPreset: initialRoom.eventPreset,
            participantMode: initialRoom.participantMode || 'teams',
            previewOnly: Boolean(initialRoom.previewOnly),
            clientId: ws.clientId,
            serverTime: Date.now(),
            phoneNumber: initialRoom.gameState.phoneNumber,
            phoneExt: initialRoom.gameState.phoneExt,
            houses: initialRoom.gameState.houses.map((h) => ({ id: h.id, name: h.name, shortName: h.shortName, icon: h.icon, color: h.color, score: Number(h.score || 0) }))
        });
    }

    ws.on('message', (rawMsg) => {
        ws.isAlive = true;
        try {
            const data = JSON.parse(rawMsg);
            if (!data || !data.type) return;
            if (data.token && !ws.authUser) { ws.authUser = verifySessionToken(data.token); }

            if (data.type === 'PING') {
                safeSend(ws, {
                    type: 'PONG',
                    clientSentAt: data.clientSentAt || null,
                    serverTime: Date.now()
                });
                return;
            }

            if (data.type === 'CREATE_ROOM') {
                if (!ws.authUser) { safeSend(ws, { type: 'AUTH_REQUIRED' }); return; }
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
            const HOST_ONLY_WS = new Set(['REGISTER_PROJECTOR','REQUEST_LOBBY','MAP_PHONE_QUICK','UNMAP_PHONE_QUICK','SYNC_GAME_STATE','START_READING','START_ROUND','SHOW_PAUSED','PAUSE_ROUND','STOP_ROUND','REVEAL_RESULT','SIMULATE_VOTE']);
            if (HOST_ONLY_WS.has(data.type)) {
                const targetHostRoom = data.roomCode ? getRoom(data.roomCode) : room;
                if (!canAccessRoomAsHost(targetHostRoom, ws.authUser)) {
                    safeSend(ws, { type: 'AUTH_REQUIRED', roomCode: (targetHostRoom && targetHostRoom.code) || room.code });
                    return;
                }
            }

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

                // הגנה על חדר DEMO הציבורי מפני דריסת PIN וקבוצות ע״י אורחים
                if (!room.isDemo) {
                    if (typeof data.hostTitle === 'string' && data.hostTitle.trim()) {
                        room.hostTitle = data.hostTitle.trim().slice(0, 60);
                    }
                    if (typeof data.eventPreset === 'string' && VALID_EVENT_PRESETS.has(data.eventPreset.trim())) {
                        room.eventPreset = data.eventPreset.trim();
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
                                icon: h.icon || '🌟',
                                color: h.color || '#f59e0b',
                                score: Number(h.score || 0),
                                phones
                            };
                        });
                    }
                }

                if (data.screen && typeof data.screen === 'object') {
                    gs.screen = { ...gs.screen, ...data.screen };
                }

                broadcastPlayerSync(room);
                broadcastLobbyUpdate(room);
                if (!room.isDemo) scheduleRoomsPersist();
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
                            icon: h.icon || '🌟',
                            color: h.color || '#f59e0b',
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
                if (!room.isDemo) scheduleRoomsPersist();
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

            // --- הודעות משחקנים בשלט הסמארטפון (/play) ---
            if (data.type === 'JOIN_PLAYER') {
                const requestedRoomCode = sanitizeRoomCode(data.roomCode);
                if (requestedRoomCode) {
                    const targetRoom = getRoom(requestedRoomCode);
                    if (!targetRoom) {
                        safeSend(ws, { type: 'JOIN_ERROR', message: 'המשחק לא נמצא – בדקו את הקישור מול המארח.' });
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
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'נא לבחור קבוצה מהרשימה.' });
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
                        safeSend(ws, { type: 'REMOTE_ERROR', message: 'המשחק לא נמצא.' });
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
                    'toggle_freeze', 'next', 'prev', 'toggle_mute', 'skip_read', 'reveal'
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
                const emoji = String(data.emoji || '👏✨').slice(0, 8);
                const text = String(data.message || 'ד״ש חם!').trim().slice(0, 60);

                broadcastToRoomRole(room, 'projector', {
                    type: 'OVERSEAS_CHEER',
                    roomCode: room.code,
                    houseId: ws.houseId,
                    houseName: house ? house.shortName : `שחקן ${ws.houseId}`,
                    houseIcon: house ? house.icon : '👏',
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
        console.log(`Or HaErua Studio Pro Server v7.0 listening on port ${PORT} (Default Room: #${DEFAULT_ROOM_CODE}, Demo: #${DEMO_ROOM_CODE})`);
    });
});