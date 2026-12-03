/**
 * ============================================================================
 * שרת הקליקרים, הסנכרון הבינלאומי והאתר של "המרוץ לאור" – משפחת תורג'מן
 * קובץ: server.js (מהדורה משודרגת v2 – שלב א׳)
 *
 * כולל:
 * 1. הגשת אתר המשחק הראשי מתיקיית public/ ודף הקליקר לחו"ל בנתיב /play
 * 2. נקודת קצה לימות המשיח (/yemot) בעלות 0 יחידות (m-1006)
 * 3. סריקת קבצי מוזיקה ומנחה בענן (/api/audio-list) לבחירה ישירה מתוך המשחק
 * 4. מנוע WebSocket בזמן אמת עם Heartbeat (כל 20 שנ') למניעת ניתוקים
 * 5. סנכרון שאלות, שעון עצר, באזזר, תוצאות אישיות וד"שים מחו"ל (/play)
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

// קידומת טלפון וירטואלית זהה ל-clickers.js כדי ש-/play יעבוד מיד גם לפני שדרוג הלקוח
const WEB_VIRTUAL_PHONE_PREFIX = '05999900';

// ============================================================================
// 2. מצב המשחק החי בזיכרון השרת
// ============================================================================
const gameState = {
    pin: process.env.FAMILY_PIN || '2026',
    houses: DEFAULT_HOUSES.map((h) => ({ ...h })),
    phoneToHouseId: new Map(), // phone -> houseId (מסונכרן מהמקרן)

    // מצב המסך הפעיל למשתתפים בחו"ל (/play)
    screen: {
        phase: 'idle', // idle | reading | answering | revealed | buzzer_waiting | buzzer_locked | paused | podium
        stageId: null,
        stageTitle: '',
        questionTag: '',
        questionTitle: '',
        questionText: '',
        options: [],
        isGolden: false,
        isPoll: false,
        durationSec: 10,
        readDelaySec: 8,
        phaseStartedAt: null,
        paused: false,
        reveal: null,
        buzzerWinner: null
    }
};

// מצב הסיבוב הפעיל לקליטת הצבעות (ימות המשיח + קליקר רשת /play)
let currentRound = {
    active: false,
    mode: 'quiz', // 'quiz' | 'buzzer'
    roundId: null,
    questionTitle: '',
    startTime: null,
    correctAnswer: null,
    responsesByPhone: new Map(),   // phone -> voteEntry
    responsesByHouseId: new Map()  // houseId -> voteEntry
};

// מעקב רצף הקשות לשיחות ימות המשיח כדי להישאר על הקו ברצף ללא ניתוק
const callCounters = new Map();

// הגבלת קצב לד"שים מחו"ל (למניעת הצפה בטעות)
const lastCheerByClient = new WeakMap();

// ============================================================================
// 3. כלי עזר: ניקוי טלפון, שידור ממוקד, רשימת מחוברים וסריקת קבצי שמע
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

function safeSend(ws, payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
        ws.send(JSON.stringify(payload));
    } catch (err) {
        console.error('WS send error:', err.message);
    }
}

function broadcastAll(payload) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(msg);
            } catch (err) {
                console.error('Broadcast error:', err.message);
            }
        }
    });
}

function broadcastToRole(role, payload) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.role === role) {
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
                houseId: client.houseId,
                houseName: house ? house.name : `בית ${client.houseId}`,
                houseIcon: house ? house.icon : '✈️',
                playerName: client.playerName || (house ? house.shortName : '')
            });
        }
    });
    return players;
}

function getConnectionCounts() {
    let projectors = 0;
    let players = 0;
    wss.clients.forEach((client) => {
        if (client.readyState !== WebSocket.OPEN) return;
        if (client.role === 'player') {
            players += 1;
        } else {
            projectors += 1;
        }
    });
    return { projectors, players };
}

function buildPlayerSyncPayload(targetHouseId) {
    const myVote = targetHouseId ? currentRound.responsesByHouseId.get(Number(targetHouseId)) || null : null;
    return {
        type: 'PLAYER_SYNC',
        serverTime: Date.now(),
        houses: gameState.houses,
        screen: gameState.screen,
        roundActive: currentRound.active,
        roundId: currentRound.roundId,
        roundMode: currentRound.mode,
        myVote: myVote ? { answer: myVote.answer, elapsedMs: myVote.elapsedMs } : null,
        onlinePlayersCount: getOnlinePlayersSummary().length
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
 * קליטת הצבעה מאוחדת (בין אם הגיעה מטלפון כשר בימות המשיח ובין אם מאח בחו"ל ב-/play)
 */
function registerIncomingVote({ phone, houseId, answer, source }) {
    const digit = String(answer || '').trim();
    if (!['1', '2', '3', '4'].includes(digit)) {
        return { accepted: false, reason: 'invalid_digit' };
    }
    if (!currentRound.active) {
        return { accepted: false, reason: 'round_closed' };
    }

    const cleanPhone = phone ? normalizePhone(phone) : makeVirtualPhoneForHouse(houseId);
    const resolvedHouseId = houseId ? Number(houseId) : resolveHouseIdFromPhone(cleanPhone);

    // בדיקת הקשה כפולה: לפי מספר טלפון או לפי מזהה בית שכבר ננעל בסיבוב הזה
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
        answer: digit,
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

    // שידור ההצבעה לכל מסכי המקרן
    broadcastToRole('projector', {
        type: 'VOTE_RECEIVED',
        roundId: currentRound.roundId,
        vote: myEntry,
        allVotes: sorted
    });

    // אם זה מצב באזזר (נר 3) — הראשון תופס ונועל מיד את הסיבוב
    if (currentRound.mode === 'buzzer') {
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

// ============================================================================
// 4. נתיבי HTTP: דף הקליקר לחו"ל (/play), רשימת קבצי שמע בענן, ודף סטטוס
// ============================================================================

// דף הקליקר הבינלאומי בזמן אמת לאחים בחו"ל
app.get('/play', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
});

// רשימת קבצי מוזיקת הרקע (BGM) וקטעי המנחה (Host) שנמצאים בענן
app.get('/api/audio-list', (req, res) => {
    const bgmList = listMp3Files(AUDIO_BGM_DIR, '/audio/bgm');
    const hostList = listMp3Files(AUDIO_HOST_DIR, '/audio/host');

    // בדיקה אם קיים גם השיר הראשי בתיקיית public/
    const rootSongs = listMp3Files(PUBLIC_DIR, '');

    res.json({
        ok: true,
        bgm: [...bgmList, ...rootSongs],
        hostCount: hostList.length,
        host: hostList.map((f) => f.name)
    });
});

// דף בדיקה מהירה שהשרת באוויר (/status)
app.get('/status', (req, res) => {
    const counts = getConnectionCounts();
    const onlinePlayers = getOnlinePlayersSummary();
    const bgmCount = listMp3Files(AUDIO_BGM_DIR, '/audio/bgm').length;
    const hostCount = listMp3Files(AUDIO_HOST_DIR, '/audio/host').length;

    res.send(`
        <html dir="rtl" lang="he">
        <head><meta charset="utf-8"><title>סטטוס שרת - המרוץ לאור</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 36px; background: #0b132b; color: #fef08a; line-height: 1.8;">
            <h1>🕎 שרת "המרוץ לאור" (מהדורה משודרגת v2) פעיל בענן!</h1>
            <div style="max-width: 560px; margin: 20px auto; padding: 20px; border-radius: 16px; background: #172554; border: 1px solid #fbbf24; color: #f8fafc;">
                <p style="font-size: 18px; margin: 6px 0;">
                    🖥️ מסכי מקרן מחוברים: <strong>${counts.projectors}</strong><br>
                    ✈️ אחים מחו״ל מחוברים ב-/play: <strong>${counts.players}</strong>
                    ${onlinePlayers.length ? `(${onlinePlayers.map((p) => p.houseName).join(', ')})` : ''}<br>
                    📞 סטטוס סיבוב: <strong>${currentRound.active ? 'פתוח להצבעה ✅' : 'ממתין לשאלה הבאה ⏳'}</strong><br>
                    🎙️ קבצי מנחה בענן: <strong>${hostCount}</strong> • 🎵 שירי רקע בענן: <strong>${bgmCount}</strong><br>
                    🔑 קוד כניסה למשחק מחו״ל (PIN): <strong>${gameState.pin}</strong>
                </p>
            </div>
            <p style="color: #cbd5e1; font-size: 15px;">
                <a href="/" style="color:#fde047; font-weight:bold;">📺 למסך המקרן הראשי</a> &nbsp;•&nbsp;
                <a href="/play" style="color:#34d399; font-weight:bold;">✈️ למסך הקליקר לחו״ל (/play)</a> &nbsp;•&nbsp;
                API לימות המשיח: <code>/yemot</code>
            </p>
        </body>
        </html>
    `);
});

// ============================================================================
// 5. נקודת הקצה של ימות המשיח (type=api) – בעלות 0 יחידות!
// ============================================================================
app.all('/yemot', (req, res) => {
    try {
        const params = { ...req.query, ...req.body };
        const callId = params.ApiCallId || `call_${Date.now()}`;
        const phone = normalizePhone(params.ApiPhone);

        const currentStep = callCounters.get(callId) || 1;
        const expectedKey = `k${currentStep}`;
        const pressedDigit = params[expectedKey];

        if (pressedDigit) {
            const nextStep = currentStep + 1;
            callCounters.set(callId, nextStep);

            if (['1', '2', '3', '4'].includes(String(pressedDigit))) {
                registerIncomingVote({
                    phone,
                    houseId: null,
                    answer: String(pressedDigit),
                    source: 'yemot'
                });
            }

            // צליל ביפ מובנה של ימות המשיח (0 יחידות) והישארות על הקו להקשה הבאה
            res.type('text/plain; charset=utf-8');
            return res.send(`read=m-1006=k${nextStep},no,1,1,15,No`);
        }

        res.type('text/plain; charset=utf-8');
        return res.send(`read=m-1006=${expectedKey},no,1,1,15,No`);
    } catch (err) {
        console.error('Yemot endpoint error:', err);
        res.type('text/plain; charset=utf-8');
        return res.send('read=m-1006=k1,no,1,1,15,No');
    }
});

// ============================================================================
// 6. חיבור WebSocket בזמן אמת (מקרן ראשי + אחים מחו"ל ב-/play) + Heartbeat
// ============================================================================
wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.role = 'projector'; // ברירת מחדל לתאימות מלאה לאחור עם המקרן
    ws.houseId = null;
    ws.playerName = '';

    ws.on('pong', () => {
        ws.isAlive = true;
    });

    // שליחת סטטוס ראשוני בעת התחברות
    safeSend(ws, {
        type: 'SYNC_STATE',
        active: currentRound.active,
        roundId: currentRound.roundId,
        allVotes: getSortedResponses(),
        onlinePlayers: getOnlinePlayersSummary(),
        pin: gameState.pin,
        houses: gameState.houses
    });

    ws.on('message', (rawMsg) => {
        ws.isAlive = true;
        try {
            const data = JSON.parse(rawMsg);
            if (!data || !data.type) return;

            // --- אות דופק מהדפדפן (שומר על חיבור חי באפס קטיעות) ---
            if (data.type === 'PING') {
                safeSend(ws, { type: 'PONG', serverTime: Date.now() });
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
                return;
            }

            // סנכרון בתים, ניקוד, מיפוי טלפונים וקוד PIN מהמקרן
            if (data.type === 'SYNC_GAME_STATE') {
                ws.role = 'projector';
                if (typeof data.pin === 'string' && data.pin.trim().length >= 2) {
                    gameState.pin = data.pin.trim();
                }
                if (Array.isArray(data.houses) && data.houses.length > 0) {
                    gameState.houses = data.houses.map((h) => ({
                        id: Number(h.id),
                        name: h.name || '',
                        shortName: h.shortName || h.name || '',
                        icon: h.icon || '🏠',
                        color: h.color || '#fbbf24',
                        score: Number(h.score || 0)
                    }));

                    // עדכון מפת טלפונים לזיהוי הקשה כפולה גם דרך ימות המשיח
                    gameState.phoneToHouseId.clear();
                    data.houses.forEach((h) => {
                        if (Array.isArray(h.phones)) {
                            h.phones.forEach((p) => {
                                const clean = normalizePhone(p);
                                if (clean !== 'unknown') {
                                    gameState.phoneToHouseId.set(clean, Number(h.id));
                                }
                            });
                        }
                    });
                }
                if (data.screen && typeof data.screen === 'object') {
                    gameState.screen = { ...gameState.screen, ...data.screen };
                }
                broadcastPlayerSync();
                return;
            }

            // תחילת שלב קריאת שאלה (משודר מיד לאחים בחו"ל כדי שיקראו יחד עם הסלון!)
            if (data.type === 'START_READING') {
                ws.role = 'projector';
                currentRound.active = false;
                currentRound.responsesByPhone.clear();
                currentRound.responsesByHouseId.clear();
                currentRound.roundId = data.roundId || `read_${Date.now()}`;

                gameState.screen = {
                    phase: 'reading',
                    stageId: data.stageId || null,
                    stageTitle: data.stageTitle || '',
                    questionTag: data.questionTag || '',
                    questionTitle: data.questionTitle || '',
                    questionText: data.questionText || '',
                    options: Array.isArray(data.options) ? data.options : [],
                    isGolden: Boolean(data.isGolden),
                    isPoll: Boolean(data.isPoll),
                    durationSec: Number(data.durationSec || 10),
                    readDelaySec: Number(data.readDelaySec || 8),
                    phaseStartedAt: Date.now(),
                    paused: false,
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
                    stageTitle: data.stageTitle || gameState.screen.stageTitle,
                    questionTag: data.questionTag || gameState.screen.questionTag,
                    questionTitle: data.questionTitle || gameState.screen.questionTitle,
                    questionText: data.questionText || data.questionTitle || gameState.screen.questionText,
                    options: Array.isArray(data.options) && data.options.length ? data.options : gameState.screen.options,
                    isGolden: data.isGolden !== undefined ? Boolean(data.isGolden) : gameState.screen.isGolden,
                    isPoll: data.isPoll !== undefined ? Boolean(data.isPoll) : gameState.screen.isPoll,
                    durationSec: Number(data.durationSec || gameState.screen.durationSec || 10),
                    phaseStartedAt: currentRound.startTime,
                    paused: false,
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

            // השהייה / המשך שעון (פאנל קיצורי במאי)
            if (data.type === 'PAUSE_ROUND') {
                gameState.screen.paused = Boolean(data.paused);
                broadcastPlayerSync();
                return;
            }

            // עצירת סיבוב (אופציונלי עם נתוני חשיפה)
            if (data.type === 'STOP_ROUND') {
                currentRound.active = false;
                if (data.reveal) {
                    gameState.screen.phase = 'revealed';
                    gameState.screen.reveal = data.reveal;
                } else if (data.nextPhase) {
                    gameState.screen.phase = data.nextPhase;
                } else if (gameState.screen.phase === 'answering' || gameState.screen.phase === 'reading' || gameState.screen.phase === 'buzzer_waiting') {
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

            // שידור תוצאות חשיפה מפורטות לאחים בחו"ל (מי צדק, מהירות וניקוד מעודכן)
            if (data.type === 'REVEAL_RESULT') {
                currentRound.active = false;
                if (Array.isArray(data.houses)) {
                    gameState.houses = data.houses.map((h) => ({
                        id: Number(h.id),
                        name: h.name || '',
                        shortName: h.shortName || h.name || '',
                        icon: h.icon || '🏠',
                        color: h.color || '#fbbf24',
                        score: Number(h.score || 0)
                    }));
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
            // הודעות מאחים מחו"ל בדף הקליקר הבינלאומי (/play)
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
                    house,
                    sync: buildPlayerSyncPayload(house.id)
                });

                // עדכון מסך המקרן שאח מחו"ל התחבר!
                broadcastToRole('projector', {
                    type: 'PLAYERS_UPDATED',
                    joined: {
                        houseId: house.id,
                        houseName: house.name,
                        houseIcon: house.icon,
                        playerName: ws.playerName
                    },
                    onlinePlayers: getOnlinePlayersSummary()
                });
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
            }
        } catch (err) {
            console.error('WebSocket message error:', err.message);
        }
    });

    ws.on('close', () => {
        if (ws.role === 'player') {
            broadcastToRole('projector', {
                type: 'PLAYERS_UPDATED',
                onlinePlayers: getOnlinePlayersSummary()
            });
        }
    });
});

// ============================================================================
// 7. מנגנון Heartbeat כל 20 שניות למניעת ניתוקים שקטים + ניקוי זיכרון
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

wss.on('close', () => {
    clearInterval(heartbeatInterval);
});

// ניקוי מוני שיחות ישנים של ימות המשיח אחת לשעה
setInterval(() => {
    if (callCounters.size > 500) {
        callCounters.clear();
    }
}, 60 * 60 * 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Hanukkah Clicker Server v2 listening on port ${PORT}`);
});