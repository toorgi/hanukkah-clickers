/**
 * ============================================================================
 * שרת הקליקרים, הלובי החי, הווידאו הדו-כיווני והאתר – "המרוץ לאור" (v4.0 Multi-Room)
 * קובץ: server.js (תשתית SaaS רבת-חדרים עם תאימות מלאה 100% למשחק הקיים)
 *
 * כולל:
 * 1. מנוע חדרים מבודדים הרמטית (activeRooms: Map<roomCode, RoomSession>):
 *    מאות משפחות/אירועים יכולים לשחק במקביל ללא שום התנגשות בניקוד, בשמע או ב-WebRTC
 * 2. תאימות מלאה לאחור: חיבור רגיל ללא roomCode מנותב אוטומטית לחדר ברירת המחדל (2026)
 * 3. נקודת קצה חכמה לימות המשיח (/yemot) ב-0 יחידות התומכת ב-3 מצבים:
 *    - קו ייעודי לחדר (?room=4821)
 *    - קו מסחרי משותף ללא פרסומות (?multi=1 או YEMOT_MULTI_ROOM=1) עם קליטת קוד משחק
 *      בן 4 ספרות וזיכרון אוטומטי של הטלפון ל-12 שעות במקרה של ניתוק וחיוג מחדש!
 *    - מצב ברירת מחדל התואם 100% לשלוחה 7 הקיימת
 * 4. נתיבי /play/:roomCode, API ליצירת חדרים (POST /api/rooms) ולוח סטטוס רב-חדרים (/status)
 * 5. הגנת SYNC_GAME_STATE, UNMAP_PHONE_QUICK, Debounce ללובי (150ms), הקפאה גלובלית,
 *    מנוע WebRTC Glare-Free מבודד לחדר ו-Heartbeat כל 20 שנ׳ + ניקוי חדרים ישנים
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const url = require('url');
const express = require('express');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PUBLIC_DIR = path.join(__dirname, 'public');
const AUDIO_BGM_DIR = path.join(PUBLIC_DIR, 'audio', 'bgm');
const AUDIO_HOST_DIR = path.join(PUBLIC_DIR, 'audio', 'host');
const AUDIO_HOUSES_DIR = path.join(PUBLIC_DIR, 'audio', 'houses');

// הגשת כל קבצי הממשק, העיצוב, הסקריפטים וקבצי השמע מתיקיית public/
app.use(express.static(PUBLIC_DIR));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ============================================================================
// 1. קבועים וברירת מחדל של 10 הבתים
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
const IDLE_ROOM_TTL_MS = 24 * 60 * 60 * 1000;         // ניקוי חדרים זמניים אחרי 24 שעות חוסר פעילות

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

// קידומת טלפון וירטואלית לסימולטור ולקליקרים מחו"ל (/play)
const WEB_VIRTUAL_PHONE_PREFIX = '05999900';

// ============================================================================
// 2. מנוע החדרים המבודדים (Multi-Room Store) וזיכרון טלפון -> חדר (12 שעות)
// ============================================================================
let clientIdSequence = 1;

// roomCode (4 ספרות) -> RoomSession
const activeRooms = new Map();

// normalizedPhone -> { roomCode, updatedAt } (לשחזור חדר אוטומטי אם שיחה התנתקה)
const phoneToRoomMemory = new Map();

// הגבלת קצב לד"שים מחו"ל (למניעת הצפה בטעות)
const lastCheerByClient = new WeakMap();

function sanitizeRoomCode(raw) {
    const clean = String(raw || '').replace(/[^0-9A-Za-z_-]/g, '').trim().slice(0, 12);
    return clean || '';
}

function generateUniqueRoomCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = String(1000 + Math.floor(Math.random() * 9000));
        if (!activeRooms.has(candidate)) {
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

    const room = {
        code,
        hostTitle: String(options.hostTitle || (code === DEFAULT_ROOM_CODE ? 'משפחת תורג׳מן (חדר ראשי)' : `חדר משחק #${code}`)).slice(0, 60),
        createdAt: now,
        lastActivityAt: now,
        lobbyBroadcastTimer: null,

        gameState: {
            pin: String(options.pin || (code === DEFAULT_ROOM_CODE ? (process.env.FAMILY_PIN || '2026') : code)).trim(),
            phoneNumber: String(options.phoneNumber || process.env.GAME_PHONE || '077-532-9536').trim(),
            phoneExt: String(options.phoneExt || process.env.GAME_EXT || '7').trim(),
            meetFallbackUrl: String(options.meetFallbackUrl || process.env.MEET_FALLBACK_URL || '').trim(),
            houses: DEFAULT_HOUSES.map((h) => ({ ...h, phones: [] })),
            phoneToHouseId: new Map(), // normalizedPhone -> houseId

            // הקפאת תוכנית גלובלית (כפתור ⏸️ עצור תוכנית / מקש P)
            showPaused: false,
            pausedAt: null,
            pauseReason: '',

            // מצב המסך הפעיל למשתתפים בחו"ל (/play)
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

        // מצב הסיבוב הפעיל לקליטת הצבעות בחדר זה בלבד
        currentRound: {
            active: false,
            paused: false,
            pausedAt: null,
            mode: 'quiz', // 'quiz' | 'buzzer'
            roundId: null,
            questionTitle: '',
            startTime: null,
            correctAnswer: null,
            responsesByPhone: new Map(),   // phone -> voteEntry
            responsesByHouseId: new Map()  // houseId -> voteEntry
        },

        // מעקב שיחות חיות בימות המשיח בחדר זה בלבד
        activeYemotCalls: new Map(), // callId -> { phone, lastHandledK, connectedAt, lastSeenAt }

        // מעקב נוכחות טלפונים ללובי של חדר זה בלבד
        phonePresenceMap: new Map(), // normalizedPhone -> { phone, status, lastSeenAt, disconnectedAt, callIds: Set }

        // יומן אבחון חי (8 אירועים אחרונים מימות המשיח עבור חדר זה)
        recentYemotEvents: []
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

// יצירת חדר ברירת המחדל מיד עם עליית השרת לתאימות מלאה 100%
createRoomSession(DEFAULT_ROOM_CODE, {
    hostTitle: 'משפחת תורג׳מן (חדר ראשי)'
});

// ============================================================================
// 3. כלי עזר מבודדים לחדר (טלפונים, שידור ממוקד, לובי חי, WebRTC וקבצי שמע)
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
    return WEB_VIRTUAL_PHONE_PREFIX + String(houseId).padStart(2, '0');
}

function resolveHouseIdFromPhone(room, phone) {
    const clean = normalizePhone(phone);
    if (clean.startsWith(WEB_VIRTUAL_PHONE_PREFIX) && clean.length === 10) {
        const id = parseInt(clean.slice(-2), 10);
        if (id >= 1 && id <= 20) return id;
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
                houseName: house ? house.name : `בית ${client.houseId}`,
                houseShortName: house ? house.shortName : `בית ${client.houseId}`,
                houseIcon: house ? house.icon : '✈️',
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
                    ? 'אולפן הסלון 🕎'
                    : (house ? house.name : `בית ${client.houseId || ''}`),
                houseShortName: client.role === 'projector'
                    ? 'אולפן הסלון'
                    : (house ? house.shortName : ''),
                houseIcon: client.role === 'projector' ? '🕎' : (house ? house.icon : '✈️'),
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
        } else {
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
    if (clean === 'unknown' || clean.length < 7 || hId < 1 || hId > 20) return false;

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

/**
 * בונה תמונת מצב מלאה למסך הלובי החי ("מי כבר מחובר?") עבור חדר מסוים בלבד
 */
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

/**
 * שידור עדכון לובי לחדר הספציפי עם Debounce (150ms)
 */
function broadcastLobbyUpdate(room) {
    if (!room || room.lobbyBroadcastTimer) return;
    room.lobbyBroadcastTimer = setTimeout(() => {
        room.lobbyBroadcastTimer = null;
        broadcastToRoomRole(room, 'projector', {
            type: 'LOBBY_UPDATED',
            roomCode: room.code,
            lobby: buildLobbySnapshot(room)
        });
    }, 150);
}

function buildPlayerSyncPayload(room, targetHouseId) {
    const gs = room.gameState;
    const cr = room.currentRound;
    const myVote = targetHouseId ? cr.responsesByHouseId.get(Number(targetHouseId)) || null : null;
    const salonRtcActive = getActiveRtcPeers(room, 'projector').length > 0;

    return {
        type: 'PLAYER_SYNC',
        roomCode: room.code,
        serverTime: Date.now(),
        houses: gs.houses,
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

function buildInitialSyncPayload(room, ws) {
    return {
        type: 'SYNC_STATE',
        roomCode: room.code,
        hostTitle: room.hostTitle,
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

/**
 * הקפאה והפשרה גלובלית של החדר עם קיזוז זמן מדויק לשעון השאלה ול-/play
 */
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
}

/**
 * קליטת הצבעה מאוחדת בחדר ספציפי (ימות המשיח + קליקר חו"ל /play + סימולטור)
 */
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
// 4. נתיבי HTTP: /play, /play/:roomCode, API חדרים, רשימת שמע ו-/status רב-חדרים
// ============================================================================
app.get('/play', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

app.get('/play/:roomCode', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

// פתיחת חדר משחק מבודד חדש ללקוח (SaaS API)
app.post('/api/rooms', (req, res) => {
    try {
        const body = req.body || {};
        const requestedCode = sanitizeRoomCode(body.roomCode);
        const room = requestedCode && !activeRooms.has(requestedCode)
            ? createRoomSession(requestedCode, body)
            : createRoomSession(generateUniqueRoomCode(), body);

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        res.json({
            ok: true,
            roomCode: room.code,
            hostTitle: room.hostTitle,
            pin: room.gameState.pin,
            playUrl: `${baseUrl}/play/${encodeURIComponent(room.code)}?pin=${encodeURIComponent(room.gameState.pin)}`,
            projectorUrl: `${baseUrl}/?room=${encodeURIComponent(room.code)}`,
            yemotDedicatedUrl: `${baseUrl}/yemot?room=${encodeURIComponent(room.code)}`
        });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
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
                <td style="padding: 6px 8px;">${l.connectedCount}/${l.totalHouses}</td>
                <td style="padding: 6px 8px;">🖥️ ${c.projectors} • ✈️ ${c.players} • ☎️ ${c.activePhones}</td>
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
        <head><meta charset="utf-8"><title>סטטוס שרת v4.0 Multi-Room - המרוץ לאור</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 30px; background: #030611; color: #fef08a; line-height: 1.8;">
            <h1>🕎 שרת "המרוץ לאור" (v4.0 Multi-Room SaaS) פעיל בענן!</h1>
            <div style="max-width: 780px; margin: 18px auto; padding: 20px; border-radius: 18px; background: #0d162d; border: 1px solid #fbbf24; color: #f8fafc;">
                <p style="font-size: 16px; margin: 6px 0;">
                    🏷️ חדר מוצג: <strong>#${focusRoom.code} (${focusRoom.hostTitle})</strong> • סה״כ חדרים פעילים בשרת: <strong>${activeRooms.size}</strong><br>
                    ☎️ מספר המשחק (ימות המשיח): <strong>${focusRoom.gameState.phoneNumber} (שלוחה ${focusRoom.gameState.phoneExt})</strong><br>
                    🏠 בתים מחוברים בלובי: <strong>${lobby.connectedCount} / ${lobby.totalHouses}</strong> (טלפונים על הקו: ${counts.activePhones} | ממופים: ${mappedCount})<br>
                    🖥️ מסכי מקרן: <strong>${counts.projectors}</strong> • ✈️ אחים ב-/play: <strong>${counts.players}</strong>
                    ${onlinePlayers.length ? `(${onlinePlayers.map((p) => p.houseName).join(', ')})` : ''}<br>
                    📞 סטטוס סיבוב: <strong>${focusRoom.gameState.showPaused ? 'מושהה ⏸️' : focusRoom.currentRound.active ? 'פתוח להצבעה ✅' : 'ממתין לשאלה הבאה ⏳'}</strong><br>
                    🎙️ קבצי מנחה: <strong>${hostCount}</strong> • 🗣️ קולות בתים: <strong>${housesCount}</strong> • 🎵 שירי רקע: <strong>${bgmCount}</strong> • 🔑 PIN: <strong>${focusRoom.gameState.pin}</strong>
                </p>
            </div>

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #0a1224; border: 1px solid #334155; color: #e2e8f0; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #fbbf24;">🏢 חדרי משחק פעילים ומבודדים כעת (${activeRooms.size})</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #334155; color: #fde047;">
                            <th style="padding: 6px 8px; text-align: right;">קוד חדר</th>
                            <th style="padding: 6px 8px; text-align: right;">שם אירוע</th>
                            <th style="padding: 6px 8px; text-align: right;">בתים</th>
                            <th style="padding: 6px 8px; text-align: right;">חיבורים</th>
                            <th style="padding: 6px 8px; text-align: right;">סטטוס</th>
                        </tr>
                    </thead>
                    <tbody>${roomRows}</tbody>
                </table>
            </div>

            <div style="max-width: 780px; margin: 16px auto; padding: 16px; border-radius: 18px; background: #0a1224; border: 1px solid #334155; color: #e2e8f0; text-align: right;">
                <h3 style="margin: 0 0 8px 0; color: #38bdf8;">📡 יומן אבחון חי (חדר #${focusRoom.code}) – 8 אירועים אחרונים מימות המשיח</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                    <thead>
                        <tr style="border-bottom: 2px solid #334155; color: #fde047;">
                            <th style="padding: 6px 8px; text-align: right;">שעה</th>
                            <th style="padding: 6px 8px; text-align: right;">טלפון</th>
                            <th style="padding: 6px 8px; text-align: right;">בית</th>
                            <th style="padding: 6px 8px; text-align: right;">פעולה</th>
                            <th style="padding: 6px 8px; text-align: right;">תוצאה</th>
                        </tr>
                    </thead>
                    <tbody>${diagRows}</tbody>
                </table>
            </div>

            <p style="color: #cbd5e1; font-size: 15px;">
                <a href="/" style="color:#fde047; font-weight:bold;">📺 למסך המקרן הראשי</a> &nbsp;•&nbsp;
                <a href="/play/${encodeURIComponent(focusRoom.code)}" style="color:#34d399; font-weight:bold;">✈️ למסך /play/${focusRoom.code}</a> &nbsp;•&nbsp;
                API לימות המשיח: <code>/yemot</code> (או <code>/yemot?multi=1</code>)
            </p>
        </body>
        </html>
    `);
});

// ============================================================================
// 5. נקודת הקצה של ימות המשיח (type=api) – תמיכה ב-Multi-Room + זיכרון 12 שעות + 0 יחידות!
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

        // 2. איתור החדר המתאים לשיחה:
        //    עדיפות א׳: שיחה שכבר רשומה בחדר
        //    עדיפות ב׳: פרמטר ?room=XXXX (קו ייעודי) או הקשת קוד משחק (params.rc)
        //    עדיפות ג׳: זיכרון אוטומטי ל-12 שעות למספר הטלפון
        //    עדיפות ד׳: במצב Multi-Room משותף — מבקש קוד משחק בן 4 ספרות; במצב רגיל — חדר ברירת המחדל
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

        // שמירת שיוך הטלפון לחדר בזיכרון ל-12 שעות (חיוג חוזר מהיר לאחר ניתוק)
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
            if (phone !== 'unknown') callInfo.phone = phone;
        }

        const resolvedHouseId = resolveHouseIdFromPhone(room, callInfo.phone);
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
                    houseId: null,
                    answer: rawVal,
                    source: 'yemot'
                });
                const resultLabel = voteResult.accepted
                    ? 'נקלט ✅'
                    : voteResult.reason === 'duplicate'
                        ? 'כפול (הבית ננעל) 🔒'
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
                result: resolvedHouse ? 'מזוהה על הקו ✅' : 'ממתין לשיוך לבית ⚠️'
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
// 6. חיבור WebSocket בזמן אמת (מבודד לחדר — מקרן + אחים ב-/play + WebRTC)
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

    // שליחת סטטוס ראשוני עבור החדר שאליו התחבר הלקוח
    safeSend(ws, buildInitialSyncPayload(initialRoom, ws));

    ws.on('message', (rawMsg) => {
        ws.isAlive = true;
        try {
            const data = JSON.parse(rawMsg);
            if (!data || !data.type) return;

            // --- אות דופק מהדפדפן + החזרת זמן שרת מדויק לחישוב clockOffset ---
            if (data.type === 'PING') {
                safeSend(ws, {
                    type: 'PONG',
                    clientSentAt: data.clientSentAt || null,
                    serverTime: Date.now()
                });
                return;
            }

            // =================================================================
            // ניהול חדרים (יצירת חדר חדש / מעבר לחדר ספציפי)
            // =================================================================
            if (data.type === 'CREATE_ROOM') {
                const requestedCode = sanitizeRoomCode(data.roomCode);
                const newRoom = requestedCode && !activeRooms.has(requestedCode)
                    ? createRoomSession(requestedCode, data)
                    : createRoomSession(generateUniqueRoomCode(), data);

                ws.roomCode = newRoom.code;
                ws.role = 'projector';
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
                if (data.role === 'projector' || data.role === 'player') {
                    ws.role = data.role;
                }
                safeSend(ws, buildInitialSyncPayload(targetRoom, ws));
                return;
            }

            // החדר הפעיל של החיבור הנוכחי
            let room = getClientRoom(ws);

            // =================================================================
            // הודעות ממסך המקרן הראשי (Projector)
            // =================================================================
            if (data.type === 'REGISTER_PROJECTOR') {
                if (data.roomCode) {
                    room = getOrCreateRoom(data.roomCode);
                    ws.roomCode = room.code;
                }
                ws.role = 'projector';
                safeSend(ws, {
                    type: 'PLAYERS_UPDATED',
                    roomCode: room.code,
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
                }
                return;
            }

            if (data.type === 'UNMAP_PHONE_QUICK') {
                if (unmapSinglePhoneInState(room, data.phone)) {
                    broadcastLobbyUpdate(room);
                }
                return;
            }

            // סנכרון בתים, ניקוד, מיפוי טלפונים, מספר טלפון וקוד PIN לחדר זה בלבד
            if (data.type === 'SYNC_GAME_STATE') {
                if (data.roomCode) {
                    room = getOrCreateRoom(data.roomCode);
                    ws.roomCode = room.code;
                }
                ws.role = 'projector';
                const gs = room.gameState;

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

            // =================================================================
            // הודעות משחקנים בדף הקליקר והווידאו הבינלאומי (/play או /play/:roomCode)
            // =================================================================
            if (data.type === 'JOIN_PLAYER') {
                const requestedRoomCode = sanitizeRoomCode(data.roomCode);
                if (requestedRoomCode) {
                    const targetRoom = getRoom(requestedRoomCode);
                    if (!targetRoom) {
                        safeSend(ws, { type: 'JOIN_ERROR', message: `חדר משחק #${requestedRoomCode} לא נמצא – בדקו את הקישור מול המארח.` });
                        return;
                    }
                    room = targetRoom;
                    ws.roomCode = room.code;
                }

                const requestedPin = String(data.pin || '').trim();
                const houseId = Number(data.houseId);
                const house = getHouseById(room, houseId);

                if (!house) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'נא לבחור בית מהרשימה.' });
                    return;
                }
                if (room.gameState.pin && requestedPin !== room.gameState.pin) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'קוד המשפחה (PIN) שגוי – בדקו מול הסלון.' });
                    return;
                }

                ws.role = 'player';
                ws.houseId = house.id;
                ws.playerName = String(data.playerName || house.shortName).trim().slice(0, 28);

                safeSend(ws, {
                    type: 'JOIN_OK',
                    roomCode: room.code,
                    clientId: ws.clientId,
                    house,
                    sync: buildPlayerSyncPayload(room, house.id)
                });

                broadcastToRoomRole(room, 'projector', {
                    type: 'PLAYERS_UPDATED',
                    roomCode: room.code,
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
                const text = String(data.message || 'ד״ש חם מחו״ל!').trim().slice(0, 60);

                broadcastToRoomRole(room, 'projector', {
                    type: 'OVERSEAS_CHEER',
                    roomCode: room.code,
                    houseId: ws.houseId,
                    houseName: house ? house.shortName : `בית ${ws.houseId}`,
                    houseIcon: house ? house.icon : '✈️',
                    playerName: ws.playerName || (house ? house.shortName : ''),
                    emoji,
                    message: text,
                    timestamp: now
                });

                safeSend(ws, { type: 'CHEER_SENT', emoji, message: text });
                return;
            }

            // =================================================================
            // מנוע WebRTC Signaling דו-כיווני מבודד לחדר (אפס זליגה בין לקוחות!)
            // =================================================================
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
                        ? 'אולפן הסלון 🕎'
                        : (house ? house.name : `בית ${ws.houseId || ''}`),
                    houseShortName: ws.role === 'projector'
                        ? 'אולפן הסלון'
                        : (house ? house.shortName : ''),
                    houseIcon: ws.role === 'projector' ? '🕎' : (house ? house.icon : '✈️'),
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
                        houseName: house ? house.name : `בית ${ws.houseId || ''}`,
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
                    message: data.message || (data.active ? '🎤 הסלון מדבר איתכם עכשיו בשידור חי!' : '')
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
// 7. Heartbeat כל 20 שנ׳ + ניקוי שיחות ימות המשיח וחדרים לא פעילים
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

    // ניקוי שיחות שהתנתקו בשקט בכל החדרים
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

        // ניקוי חדרים זמניים (לא חדר ברירת המחדל) שנותרו ריקים מעל 24 שעות
        if (room.code !== DEFAULT_ROOM_CODE && now - room.lastActivityAt > IDLE_ROOM_TTL_MS) {
            const counts = getRoomConnectionCounts(room);
            if (counts.projectors === 0 && counts.players === 0 && counts.activePhones === 0) {
                if (room.lobbyBroadcastTimer) clearTimeout(room.lobbyBroadcastTimer);
                activeRooms.delete(room.code);
            }
        }
    });

    // ניקוי זיכרון שיוך טלפון -> חדר שפג תוקפו (מעל 12 שעות)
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
server.listen(PORT, () => {
    console.log(`Hanukkah Studio Multi-Room Server v4.0 listening on port ${PORT} (Default Room: #${DEFAULT_ROOM_CODE})`);
});