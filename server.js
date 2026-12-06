/**
 * ============================================================================
 * שרת הקליקרים, הלובי החי, הווידאו הדו-כיווני והאתר – "המרוץ לאור" (v3.9)
 * קובץ: server.js (משפחת תורג'מן)
 *
 * כולל:
 * 1. הגשת אתר המשחק הראשי מתיקיית public/ ודף הקליקר+וידאו לחו"ל בנתיב /play
 * 2. נקודת קצה נקייה ושקטה לימות המשיח (/yemot) בעלות 0 יחידות, זיהוי maxK
 *    דינמי לערבים ארוכים, באזזר פתוח לכל ספרה (0-9) ומעקב חי מי על הקו ללובי
 * 3. תמיכה מלאה ב-20+ טלפונים במקביל (10 זוגות):
 *    - הגנת SYNC_GAME_STATE מפני מחיקת מיפוי ע"י לשונית ריקה
 *    - תמיכה ב-UNMAP_PHONE_QUICK להסרת טלפון בודד בזמן אמת
 *    - Debounce של 150ms לעדכוני לובי צפופים
 *    - יומן אבחון חי (8 אירועים אחרונים מימות המשיח) בעמוד /status
 * 4. מנגנון עצור/המשך תוכנית גלובלי (SHOW_PAUSED / PAUSE_ROUND) המקפיא הצבעות
 *    ומקזז אוטומטית את זמן ההפסקה משעון השאלה ומשעון /play
 * 5. מנוע WebRTC Signaling מובנה לשיחת וידאו ושמע דו-כיוונית חיה בין הסלון לחו"ל
 * 6. סריקת קבצי מוזיקה ומנחה בענן (/api/audio-list), Heartbeat כל 20 שנ׳ וד״שים
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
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
// 1. ברירת מחדל של 10 הבתים (מתעדכן אוטומטית מהמקרן הראשי בכל סנכרון)
// ============================================================================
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
// 2. מצב המשחק החי בזיכרון השרת
// ============================================================================
let clientIdSequence = 1;

const gameState = {
    pin: process.env.FAMILY_PIN || '2026',
    phoneNumber: process.env.GAME_PHONE || '077-532-9536',
    phoneExt: process.env.GAME_EXT || '7',
    meetFallbackUrl: process.env.MEET_FALLBACK_URL || '',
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
};

// מצב הסיבוב הפעיל לקליטת הצבעות (ימות המשיח + קליקר רשת /play)
let currentRound = {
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
};

// מעקב שיחות חיות בימות המשיח למניעת לולאות ולתצוגת הלובי ("מי כבר מחובר?")
// callId -> { phone, lastHandledK, connectedAt, lastSeenAt }
const activeYemotCalls = new Map();

// מעקב סטטוס לפי מספר טלפון (עבור מסך הלובי החי)
// normalizedPhone -> { phone, status: 'connected' | 'disconnected', lastSeenAt, disconnectedAt, callIds: Set }
const phonePresenceMap = new Map();

// יומן אבחון חי ל-8 האירועים האחרונים שהגיעו מימות המשיח (מוצג בעמוד /status)
const recentYemotEvents = [];

// טיימר Debounce (150ms) לאיחוד שידורי לובי צפופים כש-20 טלפונים מחייגים במקביל
let lobbyBroadcastTimer = null;

// הגבלת קצב לד"שים מחו"ל (למניעת הצפה בטעות)
const lastCheerByClient = new WeakMap();

// ============================================================================
// 3. כלי עזר: ניקוי טלפון, שידור ממוקד, לובי חי, WebRTC וסריקת קבצי שמע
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

function resolveHouseIdFromPhone(phone) {
    const clean = normalizePhone(phone);
    if (clean.startsWith(WEB_VIRTUAL_PHONE_PREFIX) && clean.length === 10) {
        const id = parseInt(clean.slice(-2), 10);
        if (id >= 1 && id <= 10) return id;
    }
    if (gameState.phoneToHouseId.has(clean)) {
        return gameState.phoneToHouseId.get(clean);
    }
    return null;
}

function getHouseById(houseId) {
    return gameState.houses.find((h) => Number(h.id) === Number(houseId)) || null;
}

function findClientById(clientId) {
    if (!clientId) return null;
    for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN && client.clientId === clientId) {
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

function broadcastAll(payload, excludeWs = null) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
            try {
                client.send(msg);
            } catch (err) {
                console.error('Broadcast error:', err.message);
            }
        }
    });
}

function broadcastToRole(role, payload, excludeWs = null) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (client !== excludeWs && client.readyState === WebSocket.OPEN && client.role === role) {
            try {
                client.send(msg);
            } catch (err) {
                console.error('Role broadcast error:', err.message);
            }
        }
    });
}

function getSortedResponses() {
    const list = Array.from(currentRound.responsesByPhone.values())
        .sort((a, b) => a.elapsedMs - b.elapsedMs);
    return list.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function getOnlinePlayersSummary() {
    const players = [];
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.role === 'player' && client.houseId) {
            const house = getHouseById(client.houseId);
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

function getActiveRtcPeers(targetRole) {
    const peers = [];
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.rtcJoined && (!targetRole || client.role === targetRole)) {
            const house = client.houseId ? getHouseById(client.houseId) : null;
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

function getConnectionCounts() {
    let projectors = 0;
    let players = 0;
    let activePhones = 0;

    wss.clients.forEach((client) => {
        if (client.readyState !== WebSocket.OPEN) return;
        if (client.role === 'player') {
            players += 1;
        } else {
            projectors += 1;
        }
    });

    phonePresenceMap.forEach((entry) => {
        if (entry.status === 'connected') activePhones += 1;
    });

    return { projectors, players, activePhones };
}

function recordYemotDiagEvent(entry) {
    recentYemotEvents.unshift({
        time: new Date().toLocaleTimeString('he-IL', { hour12: false }),
        phone: entry.phone || 'unknown',
        houseName: entry.houseName || 'לא ממופה',
        action: entry.action || '',
        result: entry.result || ''
    });
    if (recentYemotEvents.length > 8) {
        recentYemotEvents.length = 8;
    }
}

function mapSinglePhoneInState(rawPhone, houseId) {
    const clean = normalizePhone(rawPhone);
    const hId = Number(houseId);
    if (clean === 'unknown' || clean.length < 7 || hId < 1 || hId > 10) return false;

    gameState.phoneToHouseId.set(clean, hId);
    gameState.houses.forEach((h) => {
        if (!Array.isArray(h.phones)) h.phones = [];
        h.phones = h.phones.filter((p) => normalizePhone(p) !== clean);
        if (Number(h.id) === hId) {
            h.phones.push(clean);
        }
    });
    return true;
}

function unmapSinglePhoneInState(rawPhone) {
    const clean = normalizePhone(rawPhone);
    if (clean === 'unknown') return false;

    const existed = gameState.phoneToHouseId.delete(clean);
    gameState.houses.forEach((h) => {
        if (Array.isArray(h.phones)) {
            h.phones = h.phones.filter((p) => normalizePhone(p) !== clean);
        }
    });
    return existed;
}

/**
 * בונה תמונת מצב מלאה למסך הלובי החי ("מי כבר מחובר?") כולל מיפוי זוגות (2+ טלפונים)
 */
function buildLobbySnapshot() {
    const onlinePlayers = getOnlinePlayersSummary();
    const unmappedCallers = [];

    const housePhonesMap = new Map();
    gameState.houses.forEach((h) => {
        housePhonesMap.set(h.id, {
            mappedPhones: [],
            connectedPhones: [],
            disconnectedPhones: []
        });
    });

    // איסוף כל הטלפונים הממופים לכל בית
    gameState.phoneToHouseId.forEach((houseId, phone) => {
        if (housePhonesMap.has(houseId)) {
            housePhonesMap.get(houseId).mappedPhones.push(phone);
        }
    });

    phonePresenceMap.forEach((entry) => {
        const houseId = resolveHouseIdFromPhone(entry.phone);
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
    const housesStatus = gameState.houses.map((h) => {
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
        serverTime: Date.now(),
        phoneNumber: gameState.phoneNumber,
        phoneExt: gameState.phoneExt,
        pin: gameState.pin,
        connectedCount: connectedHousesCount,
        totalHouses: gameState.houses.length,
        totalMappedPhones: gameState.phoneToHouseId.size,
        housesStatus,
        unmappedCallers: unmappedCallers.slice(0, 15)
    };
}

/**
 * שידור עדכון לובי עם Debounce (150ms) למניעת עומס כש-20 טלפונים מחייגים במקביל
 */
function broadcastLobbyUpdate() {
    if (lobbyBroadcastTimer) return;
    lobbyBroadcastTimer = setTimeout(() => {
        lobbyBroadcastTimer = null;
        broadcastToRole('projector', {
            type: 'LOBBY_UPDATED',
            lobby: buildLobbySnapshot()
        });
    }, 150);
}

function buildPlayerSyncPayload(targetHouseId) {
    const myVote = targetHouseId ? currentRound.responsesByHouseId.get(Number(targetHouseId)) || null : null;
    const salonRtcActive = getActiveRtcPeers('projector').length > 0;

    return {
        type: 'PLAYER_SYNC',
        serverTime: Date.now(),
        houses: gameState.houses,
        screen: {
            ...gameState.screen,
            paused: Boolean(gameState.showPaused || gameState.screen.paused),
            pauseReason: gameState.pauseReason || gameState.screen.pauseReason || ''
        },
        showPaused: Boolean(gameState.showPaused),
        roundActive: Boolean(currentRound.active && !currentRound.paused && !gameState.showPaused),
        roundId: currentRound.roundId,
        roundMode: currentRound.mode,
        myVote: myVote ? { answer: myVote.answer, elapsedMs: myVote.elapsedMs } : null,
        onlinePlayersCount: getOnlinePlayersSummary().length,
        phoneNumber: gameState.phoneNumber,
        phoneExt: gameState.phoneExt,
        meetFallbackUrl: gameState.meetFallbackUrl || '',
        salonRtcActive
    };
}

function broadcastPlayerSync() {
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.role === 'player') {
            safeSend(client, buildPlayerSyncPayload(client.houseId));
        }
    });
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
 * הקפאה והפשרה גלובלית של התוכנית עם קיזוז זמן מדויק לשעון השאלה ול-/play
 */
function setShowPausedState(paused, reason = '') {
    const nextPaused = Boolean(paused);
    const now = Date.now();

    if (nextPaused && !gameState.showPaused) {
        gameState.showPaused = true;
        gameState.pausedAt = now;
        gameState.pauseReason = String(reason || '').trim();
        gameState.screen.paused = true;
        gameState.screen.pauseReason = gameState.pauseReason;

        if (currentRound.active) {
            currentRound.paused = true;
            currentRound.pausedAt = now;
        }
    } else if (!nextPaused && gameState.showPaused) {
        const pauseDeltaMs = Math.max(0, now - (gameState.pausedAt || now));
        if (currentRound.startTime) {
            currentRound.startTime += pauseDeltaMs;
        }
        if (gameState.screen.phaseStartedAt) {
            gameState.screen.phaseStartedAt += pauseDeltaMs;
        }

        gameState.showPaused = false;
        gameState.pausedAt = null;
        gameState.pauseReason = '';
        gameState.screen.paused = false;
        gameState.screen.pauseReason = '';
        currentRound.paused = false;
        currentRound.pausedAt = null;
    } else {
        gameState.screen.paused = nextPaused;
        if (reason !== undefined) {
            gameState.pauseReason = String(reason || '').trim();
            gameState.screen.pauseReason = gameState.pauseReason;
        }
    }

    broadcastPlayerSync();
}

/**
 * קליטת הצבעה מאוחדת (ימות המשיח + קליקר חו"ל /play + סימולטור)
 * במצב באזזר (נר 3): מקבל כל ספרה 0-9!
 * במצב שאלה רגילה: מקבל 1-4.
 */
function registerIncomingVote({ phone, houseId, answer, source }) {
    const digit = String(answer || '').trim();
    const isBuzzer = currentRound.mode === 'buzzer';

    if (isBuzzer) {
        if (!/^[0-9]$/.test(digit)) {
            return { accepted: false, reason: 'invalid_digit' };
        }
    } else if (!['1', '2', '3', '4'].includes(digit)) {
        return { accepted: false, reason: 'invalid_digit' };
    }

    if (gameState.showPaused || currentRound.paused) {
        return { accepted: false, reason: 'paused' };
    }

    if (!currentRound.active) {
        return { accepted: false, reason: 'round_closed' };
    }

    const cleanPhone = phone ? normalizePhone(phone) : makeVirtualPhoneForHouse(houseId);
    const resolvedHouseId = houseId ? Number(houseId) : resolveHouseIdFromPhone(cleanPhone);

    // בדיקת הקשה כפולה לפי טלפון או לפי בית שכבר ננעל בסיבוב הזה
    const isDuplicateByPhone = currentRound.responsesByPhone.has(cleanPhone);
    const isDuplicateByHouse = resolvedHouseId && currentRound.responsesByHouseId.has(resolvedHouseId);

    if (isDuplicateByPhone || isDuplicateByHouse) {
        const house = resolvedHouseId ? getHouseById(resolvedHouseId) : null;
        broadcastToRole('projector', {
            type: 'DUPLICATE_VOTE',
            roundId: currentRound.roundId,
            phone: cleanPhone,
            houseId: resolvedHouseId,
            houseName: house ? house.shortName : null,
            source: source || 'phone'
        });
        return { accepted: false, reason: 'duplicate', houseId: resolvedHouseId };
    }

    const now = Date.now();
    const elapsedMs = Math.max(1, now - (currentRound.startTime || now));
    const entry = {
        phone: cleanPhone,
        houseId: resolvedHouseId || null,
        answer: isBuzzer ? '1' : digit,
        rawDigit: digit,
        elapsedMs,
        timestamp: now,
        source: source || 'phone'
    };

    currentRound.responsesByPhone.set(cleanPhone, entry);
    if (resolvedHouseId) {
        currentRound.responsesByHouseId.set(resolvedHouseId, entry);
    }

    const sorted = getSortedResponses();
    const myEntry = sorted.find((r) => r.phone === cleanPhone) || entry;

    broadcastToRole('projector', {
        type: 'VOTE_RECEIVED',
        roundId: currentRound.roundId,
        vote: myEntry,
        allVotes: sorted
    });

    // במצב באזזר (נר 3) — הראשון תופס ונועל מיד את הסיבוב
    if (isBuzzer) {
        currentRound.active = false;
        const house = resolvedHouseId ? getHouseById(resolvedHouseId) : null;
        gameState.screen.phase = 'buzzer_locked';
        gameState.screen.buzzerWinner = {
            houseId: resolvedHouseId,
            houseName: house ? house.name : cleanPhone,
            houseIcon: house ? house.icon : '🚨',
            elapsedMs
        };
        broadcastPlayerSync();
    }

    return { accepted: true, entry: myEntry };
}

/**
 * עדכון נוכחות טלפון מימות המשיח עבור מסך הלובי החי
 */
function markPhoneConnected(phone, callId) {
    if (!phone || phone === 'unknown') return false;
    const now = Date.now();
    let rec = phonePresenceMap.get(phone);
    let changed = false;

    if (!rec) {
        rec = {
            phone,
            status: 'connected',
            lastSeenAt: now,
            disconnectedAt: null,
            callIds: new Set([callId])
        };
        phonePresenceMap.set(phone, rec);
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

function markPhoneCallEnded(phone, callId) {
    if (!phone || phone === 'unknown') return false;
    const rec = phonePresenceMap.get(phone);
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
// 4. נתיבי HTTP: /play לחו"ל, רשימת שמע בענן, סטטוס לובי ודף סטטוס
// ============================================================================

app.get('/play', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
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
    res.json({
        ok: true,
        lobby: buildLobbySnapshot()
    });
});

app.get('/status', (req, res) => {
    const counts = getConnectionCounts();
    const onlinePlayers = getOnlinePlayersSummary();
    const bgmCount = listMp3Files(AUDIO_BGM_DIR, '/audio/bgm').length;
    const hostCount = listMp3Files(AUDIO_HOST_DIR, '/audio/host').length;
    const housesCount = listMp3Files(AUDIO_HOUSES_DIR, '/audio/houses').length;
    const lobby = buildLobbySnapshot();
    const mappedCount = gameState.phoneToHouseId.size;

    const diagRows = recentYemotEvents.length > 0
        ? recentYemotEvents.map((ev) => `
            <tr style="border-bottom: 1px solid #1e293b;">
                <td style="padding: 6px 8px;">${ev.time}</td>
                <td style="padding: 6px 8px; direction: ltr;">${ev.phone}</td>
                <td style="padding: 6px 8px;">${ev.houseName}</td>
                <td style="padding: 6px 8px;">${ev.action}</td>
                <td style="padding: 6px 8px; color: #34d399; font-weight: bold;">${ev.result}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="5" style="padding: 10px; color: #94a3b8;">טרם נקלטו אירועים מימות המשיח מאז הפעלת השרת</td></tr>';

    res.send(`
        <html dir="rtl" lang="he">
        <head><meta charset="utf-8"><title>סטטוס שרת v3.9 - המרוץ לאור</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 36px; background: #030611; color: #fef08a; line-height: 1.8;">
            <h1>🕎 שרת "המרוץ לאור" (מהדורת אולפן v3.9) פעיל בענן!</h1>
            <div style="max-width: 720px; margin: 20px auto; padding: 22px; border-radius: 18px; background: #0d162d; border: 1px solid #fbbf24; color: #f8fafc;">
                <p style="font-size: 17px; margin: 6px 0;">
                    ☎️ מספר המשחק (ימות המשיח): <strong>${gameState.phoneNumber} (שלוחה ${gameState.phoneExt})</strong><br>
                    🏠 בתים מחוברים בלובי כעת: <strong>${lobby.connectedCount} / ${lobby.totalHouses}</strong> (טלפונים על הקו: ${counts.activePhones} | ממופים: ${mappedCount})<br>
                    🖥️ מסכי מקרן מחוברים: <strong>${counts.projectors}</strong><br>
                    ✈️ אחים מחו״ל מחוברים ב-/play: <strong>${counts.players}</strong>
                    ${onlinePlayers.length ? `(${onlinePlayers.map((p) => p.houseName).join(', ')})` : ''}<br>
                    📞 סטטוס סיבוב: <strong>${gameState.showPaused ? 'מושהה ⏸️' : currentRound.active ? 'פתוח להצבעה ✅' : 'ממתין לשאלה הבאה ⏳'}</strong><br>
                    🎙️ קבצי מנחה בענן: <strong>${hostCount}</strong> • 🗣️ קולות בתים ועקיצות: <strong>${housesCount}</strong> • 🎵 שירי רקע: <strong>${bgmCount}</strong><br>
                    🔑 קוד כניסה לחו״ל (PIN): <strong>${gameState.pin}</strong>
                </p>
            </div>

            <div style="max-width: 720px; margin: 18px auto; padding: 18px; border-radius: 18px; background: #0a1224; border: 1px solid #334155; color: #e2e8f0; text-align: right;">
                <h3 style="margin: 0 0 10px 0; color: #38bdf8;">📡 יומן אבחון חי – 8 אירועים אחרונים מימות המשיח</h3>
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
                <a href="/play" style="color:#34d399; font-weight:bold;">✈️ למסך הקליקר והווידאו לחו״ל (/play)</a> &nbsp;•&nbsp;
                API לימות המשיח: <code>/yemot</code>
            </p>
        </body>
        </html>
    `);
});

// ============================================================================
// 5. נקודת הקצה של ימות המשיח (type=api) – קו נקי, שקט, maxK דינמי ו-0 יחידות!
// ============================================================================
app.all('/yemot', (req, res) => {
    try {
        const params = { ...req.query, ...req.body };
        const callId = String(params.ApiCallId || `call_${Date.now()}`);
        const phone = normalizePhone(params.ApiPhone);
        const now = Date.now();

        // טיפול בניתוק שיחה מימות המשיח (hangup=yes)
        if (String(params.hangup || '').toLowerCase() === 'yes') {
            const existing = activeYemotCalls.get(callId);
            const targetPhone = (existing && existing.phone) || phone;
            const hIdHangup = resolveHouseIdFromPhone(targetPhone);
            const houseHangup = hIdHangup ? getHouseById(hIdHangup) : null;
            activeYemotCalls.delete(callId);
            if (markPhoneCallEnded(targetPhone, callId)) {
                broadcastLobbyUpdate();
            }
            recordYemotDiagEvent({
                phone: targetPhone,
                houseName: houseHangup ? houseHangup.shortName : 'לא ממופה',
                action: 'ניתוק שיחה',
                result: 'התנתק מהקו'
            });
            res.type('text/plain; charset=utf-8');
            return res.send('ok');
        }

        // זיהוי דינמי של המפתח הגבוה ביותר שהגיע מהשיחה (k1, k2, ... kN)
        // מונע לולאות גם בשיחה רציפה של שעה+ או לאחר אתחול שרת!
        let maxPresentK = 0;
        for (const key of Object.keys(params)) {
            const match = /^k(\d+)$/.exec(key);
            if (match) {
                const num = parseInt(match[1], 10);
                if (num > maxPresentK) maxPresentK = num;
            }
        }

        let callInfo = activeYemotCalls.get(callId);
        const isFirstHit = !callInfo;
        if (!callInfo) {
            callInfo = {
                phone,
                lastHandledK: Math.max(0, maxPresentK - 1),
                connectedAt: now,
                lastSeenAt: now
            };
            activeYemotCalls.set(callId, callInfo);
        } else {
            callInfo.lastSeenAt = now;
            if (phone !== 'unknown') callInfo.phone = phone;
        }

        const resolvedHouseId = resolveHouseIdFromPhone(callInfo.phone);
        const resolvedHouse = resolvedHouseId ? getHouseById(resolvedHouseId) : null;
        const houseName = resolvedHouse ? resolvedHouse.shortName : 'לא ממופה';

        // עדכון נוכחות הטלפון במסך הלובי החי (נדלק ירוק ברגע החיוג לשלוחה 7!)
        const presenceChanged = markPhoneConnected(callInfo.phone, callId);
        if (presenceChanged) {
            broadcastLobbyUpdate();
        }

        // בדיקה האם התקבלה הקשה חדשה מעבר למה שכבר טופל בשיחה הזו
        if (maxPresentK > callInfo.lastHandledK) {
            const rawVal = String(params[`k${maxPresentK}`] || '').trim();
            callInfo.lastHandledK = maxPresentK;
            const nextK = maxPresentK + 1;

            // "none" מגיע רק מרענון שקט אחרי 45 שניות של המתנה (שומר על הקו ער!)
            if (rawVal && rawVal.toLowerCase() !== 'none') {
                const voteResult = registerIncomingVote({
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

                recordYemotDiagEvent({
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
            recordYemotDiagEvent({
                phone: callInfo.phone,
                houseName,
                action: 'התחבר לשלוחה',
                result: resolvedHouse ? 'מזוהה על הקו ✅' : 'ממתין לשיוך לבית ⚠️'
            });
        }

        // כניסה ראשונית לשלוחה 7 – המתנה שקטה ל-k1 (או לשלב הבא)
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
// 6. חיבור WebSocket בזמן אמת (מקרן ראשי + אחים מחו"ל ב-/play + WebRTC)
// ============================================================================
wss.on('connection', (ws) => {
    ws.clientId = `c_${clientIdSequence++}_${Math.random().toString(36).slice(2, 6)}`;
    ws.isAlive = true;
    ws.role = 'projector'; // ברירת מחדל לתאימות מלאה עם המקרן
    ws.houseId = null;
    ws.playerName = '';
    ws.rtcJoined = false;
    ws.videoActive = false;
    ws.micActive = false;

    ws.on('pong', () => {
        ws.isAlive = true;
    });

    // שליחת סטטוס ראשוני בעת התחברות
    safeSend(ws, {
        type: 'SYNC_STATE',
        clientId: ws.clientId,
        serverTime: Date.now(),
        active: currentRound.active,
        showPaused: gameState.showPaused,
        roundId: currentRound.roundId,
        allVotes: getSortedResponses(),
        onlinePlayers: getOnlinePlayersSummary(),
        lobby: buildLobbySnapshot(),
        pin: gameState.pin,
        phoneNumber: gameState.phoneNumber,
        phoneExt: gameState.phoneExt,
        meetFallbackUrl: gameState.meetFallbackUrl,
        houses: gameState.houses
    });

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
            // הודעות ממסך המקרן הראשי (Projector)
            // =================================================================
            if (data.type === 'REGISTER_PROJECTOR') {
                ws.role = 'projector';
                safeSend(ws, {
                    type: 'PLAYERS_UPDATED',
                    onlinePlayers: getOnlinePlayersSummary()
                });
                safeSend(ws, {
                    type: 'LOBBY_UPDATED',
                    lobby: buildLobbySnapshot()
                });
                return;
            }

            if (data.type === 'REQUEST_LOBBY') {
                safeSend(ws, {
                    type: 'LOBBY_UPDATED',
                    lobby: buildLobbySnapshot()
                });
                return;
            }

            // שיוך והסרה מהירה של מספר טלפון בודד (זוגות 2+ טלפונים)
            if (data.type === 'MAP_PHONE_QUICK') {
                if (mapSinglePhoneInState(data.phone, data.houseId)) {
                    broadcastLobbyUpdate();
                }
                return;
            }

            if (data.type === 'UNMAP_PHONE_QUICK') {
                if (unmapSinglePhoneInState(data.phone)) {
                    broadcastLobbyUpdate();
                }
                return;
            }

            // סנכרון בתים, ניקוד, מיפוי טלפונים, מספר טלפון וקוד PIN מהמקרן
            // כולל הגנה מפני מחיקת 20 טלפונים כאשר מתחברת לשונית דפדפן ריקה!
            if (data.type === 'SYNC_GAME_STATE') {
                ws.role = 'projector';
                if (typeof data.pin === 'string' && data.pin.trim().length >= 2) {
                    gameState.pin = data.pin.trim();
                }
                if (typeof data.phoneNumber === 'string' && data.phoneNumber.trim()) {
                    gameState.phoneNumber = data.phoneNumber.trim();
                }
                if (data.phoneExt !== undefined && String(data.phoneExt).trim()) {
                    gameState.phoneExt = String(data.phoneExt).trim();
                }
                if (typeof data.meetFallbackUrl === 'string') {
                    gameState.meetFallbackUrl = data.meetFallbackUrl.trim();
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

                    // שמירת טלפונים קיימים לפי בית במקרה שלשונית ריקה התחברה
                    const existingPhonesByHouse = new Map();
                    gameState.houses.forEach((h) => {
                        existingPhonesByHouse.set(Number(h.id), Array.isArray(h.phones) ? h.phones.slice() : []);
                    });

                    if (shouldReplacePhones) {
                        gameState.phoneToHouseId.clear();
                    }

                    gameState.houses = data.houses.map((h) => {
                        const id = Number(h.id);
                        let phones = [];
                        if (shouldReplacePhones) {
                            const seen = new Set();
                            (Array.isArray(h.phones) ? h.phones : []).forEach((p) => {
                                const clean = normalizePhone(p);
                                if (clean !== 'unknown' && clean.length >= 7 && !seen.has(clean)) {
                                    seen.add(clean);
                                    phones.push(clean);
                                    gameState.phoneToHouseId.set(clean, id);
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
                    gameState.screen = { ...gameState.screen, ...data.screen };
                }

                broadcastPlayerSync();
                broadcastLobbyUpdate();
                return;
            }

            // תחילת שלב קריאת שאלה (משודר מיד לאחים בחו"ל כדי שיקראו יחד עם הסלון!)
            if (data.type === 'START_READING') {
                ws.role = 'projector';
                currentRound.active = false;
                currentRound.paused = false;
                currentRound.pausedAt = null;
                currentRound.responsesByPhone.clear();
                currentRound.responsesByHouseId.clear();
                currentRound.roundId = data.roundId || `read_${Date.now()}`;

                gameState.screen = {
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
                    paused: Boolean(gameState.showPaused),
                    pauseReason: gameState.pauseReason || '',
                    reveal: null,
                    buzzerWinner: null
                };
                broadcastPlayerSync();
                return;
            }

            // פתיחת סיבוב הצבעה או באזזר
            if (data.type === 'START_ROUND') {
                ws.role = 'projector';
                const mode = data.mode === 'buzzer' ? 'buzzer' : 'quiz';
                currentRound = {
                    active: true,
                    paused: Boolean(gameState.showPaused),
                    pausedAt: gameState.showPaused ? Date.now() : null,
                    mode,
                    roundId: data.roundId || `r_${Date.now()}`,
                    questionTitle: data.questionTitle || '',
                    startTime: Date.now(),
                    correctAnswer: data.correctAnswer ? String(data.correctAnswer) : null,
                    responsesByPhone: new Map(),
                    responsesByHouseId: new Map()
                };

                gameState.screen = {
                    ...gameState.screen,
                    phase: mode === 'buzzer' ? 'buzzer_waiting' : 'answering',
                    stageId: data.stageId !== undefined ? data.stageId : gameState.screen.stageId,
                    stageTitle: data.stageTitle || gameState.screen.stageTitle,
                    stageTheme: data.stageTheme || gameState.screen.stageTheme || (data.stageId ? `candle-theme-${data.stageId}` : ''),
                    questionTag: data.questionTag || gameState.screen.questionTag,
                    questionTitle: data.questionTitle || gameState.screen.questionTitle,
                    questionText: data.questionText || data.questionTitle || gameState.screen.questionText,
                    options: Array.isArray(data.options) && data.options.length ? data.options : gameState.screen.options,
                    isGolden: data.isGolden !== undefined ? Boolean(data.isGolden) : gameState.screen.isGolden,
                    isPoll: data.isPoll !== undefined ? Boolean(data.isPoll) : gameState.screen.isPoll,
                    durationSec: Number(data.durationSec || gameState.screen.durationSec || 10),
                    extraTimeLabel: data.extraTimeLabel !== undefined ? String(data.extraTimeLabel || '') : (gameState.screen.extraTimeLabel || ''),
                    phaseStartedAt: currentRound.startTime,
                    paused: Boolean(gameState.showPaused),
                    pauseReason: gameState.pauseReason || '',
                    reveal: null,
                    buzzerWinner: null
                };

                broadcastToRole('projector', {
                    type: 'ROUND_STARTED',
                    roundId: currentRound.roundId,
                    startTime: currentRound.startTime
                });
                broadcastPlayerSync();
                return;
            }

            // עצור / המשך תוכנית גלובלי או השהיית שעון
            if (data.type === 'SHOW_PAUSED' || data.type === 'PAUSE_ROUND') {
                setShowPausedState(Boolean(data.paused), data.reason);
                return;
            }

            // עצירת סיבוב
            if (data.type === 'STOP_ROUND') {
                currentRound.active = false;
                currentRound.paused = false;
                currentRound.pausedAt = null;

                if (data.reveal) {
                    gameState.screen.phase = 'revealed';
                    gameState.screen.reveal = data.reveal;
                } else if (data.nextPhase) {
                    gameState.screen.phase = data.nextPhase;
                } else if (
                    gameState.screen.phase === 'answering' ||
                    gameState.screen.phase === 'reading' ||
                    gameState.screen.phase === 'buzzer_waiting'
                ) {
                    gameState.screen.phase = 'idle';
                }

                broadcastToRole('projector', {
                    type: 'ROUND_STOPPED',
                    roundId: currentRound.roundId,
                    allVotes: getSortedResponses()
                });
                broadcastPlayerSync();
                return;
            }

            // שידור תוצאות חשיפה מפורטות לאחים בחו"ל (תוך שמירת מערך הטלפונים לכל בית)
            if (data.type === 'REVEAL_RESULT') {
                currentRound.active = false;
                currentRound.paused = false;
                if (Array.isArray(data.houses)) {
                    const existingPhonesByHouse = new Map();
                    gameState.houses.forEach((h) => {
                        existingPhonesByHouse.set(Number(h.id), Array.isArray(h.phones) ? h.phones.slice() : []);
                    });
                    gameState.houses = data.houses.map((h) => {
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
                gameState.screen.phase = 'revealed';
                gameState.screen.reveal = data.reveal || null;
                broadcastPlayerSync();
                return;
            }

            // סימולציית הצבעה לבדיקה מהמקרן
            if (data.type === 'SIMULATE_VOTE' && currentRound.active) {
                registerIncomingVote({
                    phone: data.phone,
                    houseId: data.houseId || null,
                    answer: data.answer,
                    source: 'sim'
                });
                return;
            }

            // =================================================================
            // הודעות מאחים מחו"ל בדף הקליקר והווידאו הבינלאומי (/play)
            // =================================================================
            if (data.type === 'JOIN_PLAYER') {
                const requestedPin = String(data.pin || '').trim();
                const houseId = Number(data.houseId);
                const house = getHouseById(houseId);

                if (!house) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'נא לבחור בית מהרשימה.' });
                    return;
                }
                if (gameState.pin && requestedPin !== gameState.pin) {
                    safeSend(ws, { type: 'JOIN_ERROR', message: 'קוד המשפחה (PIN) שגוי – בדקו מול הסלון.' });
                    return;
                }

                ws.role = 'player';
                ws.houseId = house.id;
                ws.playerName = String(data.playerName || house.shortName).trim().slice(0, 28);

                safeSend(ws, {
                    type: 'JOIN_OK',
                    clientId: ws.clientId,
                    house,
                    sync: buildPlayerSyncPayload(house.id)
                });

                broadcastToRole('projector', {
                    type: 'PLAYERS_UPDATED',
                    joined: {
                        clientId: ws.clientId,
                        houseId: house.id,
                        houseName: house.name,
                        houseIcon: house.icon,
                        playerName: ws.playerName
                    },
                    onlinePlayers: getOnlinePlayersSummary()
                });
                broadcastLobbyUpdate();
                return;
            }

            // הצבעה או באזזר מאח בחו"ל דרך דף /play
            if (data.type === 'PLAYER_VOTE') {
                if (ws.role !== 'player' || !ws.houseId) {
                    safeSend(ws, { type: 'VOTE_REJECTED', reason: 'not_joined' });
                    return;
                }

                const result = registerIncomingVote({
                    phone: null,
                    houseId: ws.houseId,
                    answer: data.answer,
                    source: 'web'
                });

                if (result.accepted) {
                    safeSend(ws, {
                        type: 'VOTE_ACK',
                        roundId: currentRound.roundId,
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

            // שליחת ד"ש ומחיאות כפיים מחו"ל ישירות למסך המקרן בסלון!
            if (data.type === 'OVERSEAS_CHEER') {
                if (ws.role !== 'player' || !ws.houseId) return;

                const now = Date.now();
                const lastTime = lastCheerByClient.get(ws) || 0;
                if (now - lastTime < 3500) {
                    safeSend(ws, { type: 'CHEER_COOLDOWN', waitMs: 3500 - (now - lastTime) });
                    return;
                }
                lastCheerByClient.set(ws, now);

                const house = getHouseById(ws.houseId);
                const emoji = String(data.emoji || '✈️👏').slice(0, 8);
                const text = String(data.message || 'ד״ש חם מחו״ל!').trim().slice(0, 60);

                broadcastToRole('projector', {
                    type: 'OVERSEAS_CHEER',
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
            // מנוע WebRTC Signaling דו-כיווני (וידאו ושמע חי בין המקרן ל-/play)
            // חוזה נקי ללא התנגשויות (Glare-Free): המקרן תמיד יוזם RTC_OFFER!
            // =================================================================
            if (data.type === 'RTC_JOIN') {
                ws.rtcJoined = true;
                ws.videoActive = Boolean(data.videoActive);
                ws.micActive = Boolean(data.micActive);

                const house = ws.houseId ? getHouseById(ws.houseId) : null;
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

                // שולחים למצטרף את רשימת הצד הנגדי שכבר בחדר הווידאו
                const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                safeSend(ws, {
                    type: 'RTC_PEERS_LIST',
                    peers: getActiveRtcPeers(oppositeRole)
                });

                // מעדכנים את הצד הנגדי על הצטרפות המשתתף החדש
                broadcastToRole(oppositeRole, {
                    type: 'RTC_PEER_JOINED',
                    peer: peerInfo
                }, ws);

                if (ws.role === 'projector') {
                    broadcastPlayerSync();
                } else {
                    broadcastToRole('projector', {
                        type: 'PLAYERS_UPDATED',
                        onlinePlayers: getOnlinePlayersSummary()
                    });
                    broadcastLobbyUpdate();
                }
                return;
            }

            if (data.type === 'RTC_LEAVE') {
                if (ws.rtcJoined) {
                    ws.rtcJoined = false;
                    ws.videoActive = false;
                    ws.micActive = false;
                    const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                    broadcastToRole(oppositeRole, {
                        type: 'RTC_PEER_LEFT',
                        peerId: ws.clientId,
                        houseId: ws.houseId || null
                    }, ws);

                    if (ws.role === 'projector') {
                        broadcastPlayerSync();
                    } else {
                        broadcastToRole('projector', {
                            type: 'PLAYERS_UPDATED',
                            onlinePlayers: getOnlinePlayersSummary()
                        });
                        broadcastLobbyUpdate();
                    }
                }
                return;
            }

            if (data.type === 'RTC_MEDIA_STATE') {
                ws.videoActive = Boolean(data.videoActive);
                ws.micActive = Boolean(data.micActive);
                const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
                broadcastToRole(oppositeRole, {
                    type: 'RTC_PEER_STATE',
                    peerId: ws.clientId,
                    houseId: ws.houseId || null,
                    videoActive: ws.videoActive,
                    micActive: ws.micActive
                }, ws);
                if (ws.role === 'player') {
                    broadcastLobbyUpdate();
                }
                return;
            }

            if (data.type === 'RTC_REQUEST_OFFER') {
                // מאפשר לשחקן מחו"ל שהפעיל מצלמה/מיקרופון לבקש חיבור מחדש נקי מהמקרן
                const house = ws.houseId ? getHouseById(ws.houseId) : null;
                broadcastToRole('projector', {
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
                const target = findClientById(data.targetId);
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
                const target = findClientById(data.targetId);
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
                const target = findClientById(data.targetId);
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
                // הודעה מהמקרן כשהמשפחה לוחצת "🎤 דבר עם חו״ל" (מגדילה מסך ומדברת איתם)
                broadcastToRole('player', {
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
        if (ws.rtcJoined) {
            const oppositeRole = ws.role === 'projector' ? 'player' : 'projector';
            broadcastToRole(oppositeRole, {
                type: 'RTC_PEER_LEFT',
                peerId: ws.clientId,
                houseId: ws.houseId || null
            }, ws);
            if (ws.role === 'projector') {
                broadcastPlayerSync();
            }
        }

        if (ws.role === 'player') {
            broadcastToRole('projector', {
                type: 'PLAYERS_UPDATED',
                onlinePlayers: getOnlinePlayersSummary()
            });
            broadcastLobbyUpdate();
        }
    });
});

// ============================================================================
// 7. Heartbeat כל 20 שנ׳ + ניקוי שיחות ימות המשיח שהתנתקו בשקט (עבור הלובי)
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

// ימות המשיח מרענן כל 45 שניות; אם שיחה לא שלחה אות מעל 115 שניות – מסמנים שהתנתקה!
const yemotPresenceCleanupInterval = setInterval(() => {
    const now = Date.now();
    let changed = false;

    activeYemotCalls.forEach((info, callId) => {
        if (now - info.lastSeenAt > 115000) {
            activeYemotCalls.delete(callId);
            if (markPhoneCallEnded(info.phone, callId)) {
                changed = true;
            }
        }
    });

    if (changed) {
        broadcastLobbyUpdate();
    }
}, 30000);

wss.on('close', () => {
    clearInterval(heartbeatInterval);
    clearInterval(yemotPresenceCleanupInterval);
    if (lobbyBroadcastTimer) {
        clearTimeout(lobbyBroadcastTimer);
        lobbyBroadcastTimer = null;
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Hanukkah Studio Server v3.9 listening on port ${PORT}`);
});