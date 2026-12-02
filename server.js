/**
 * שרת הקליקרים והאתר של "המרוץ לאור" - משפחת תורג'מן
 * מגיש את קבצי המשחק מתיקיית public/ ומפעיל חיבור ימות המשיח + WebSocket בזמן אמת
 */

const path = require('path');
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// הגשת קבצי הממשק, העיצוב, הסקריפטים והשמע ישירות מתיקיית public/
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// מצב הסיבוב / השאלה הפעילה בזמן אמת
let currentRound = {
    active: false,
    roundId: null,
    questionTitle: '',
    startTime: null,
    correctAnswer: null, // '1' | '2' | '3' | '4'
    responses: new Map() // phone -> { phone, answer, elapsedMs, timestamp, rank }
};

// מעקב רצף הקשות לכל שיחה פעילה כדי שניתן יהיה להישאר על הקו ברצף
const callCounters = new Map();

/**
 * ניקוי מספר טלפון לפורמט ישראלי אחיד (למשל 0501234567)
 */
function normalizePhone(raw) {
    if (!raw) return 'unknown';
    let digits = String(raw).replace(/\D/g, '');
    if (digits.startsWith('972')) {
        digits = '0' + digits.slice(3);
    }
    return digits;
}

/**
 * שידור עדכון חי לכל מסכי המקרן המחוברים ב-WebSocket
 */
function broadcast(payload) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(msg);
            } catch (err) {
                console.error('Broadcast error:', err);
            }
        }
    });
}

/**
 * המרת מפת התשובות למערך ממוין לפי מהירות (מי לחץ ראשון)
 */
function getSortedResponses() {
    return Array.from(currentRound.responses.values())
        .sort((a, b) => a.elapsedMs - b.elapsedMs)
        .map((item, idx) => ({ ...item, rank: idx + 1 }));
}

// =====================================================================
// דף סטטוס לבדיקה מהירה שהשרת באוויר (/status)
// =====================================================================
app.get('/status', (req, res) => {
    res.send(`
        <html dir="rtl" lang="he">
        <body style="font-family: sans-serif; text-align: center; padding: 40px; background: #0f172a; color: #fef08a;">
            <h1>🕎 שרת הקליקרים של "המרוץ לאור" פעיל בענן!</h1>
            <p style="color: #e2e8f0; font-size: 18px;">
                מסכי מקרן מחוברים כרגע: <strong>${wss.clients.size}</strong><br>
                סטטוס שאלה: <strong>${currentRound.active ? 'פתוחה להצבעה ✅' : 'ממתין לשאלה הבאה ⏳'}</strong>
            </p>
            <p style="color: #94a3b8; font-size: 14px;">
                כתובת המשחק: <a href="/" style="color:#fde047;">למסך התוכנית הראשי</a> •
                כתובת ה-API לימות המשיח: <code>/yemot</code>
            </p>
        </body>
        </html>
    `);
});

// =====================================================================
// נקודת הקצה של ימות המשיח (type=api) - בעלות 0 יחידות!
// =====================================================================
app.all('/yemot', (req, res) => {
    try {
        const params = { ...req.query, ...req.body };
        const callId = params.ApiCallId || `call_${Date.now()}`;
        const phone = normalizePhone(params.ApiPhone);

        // איזה מספר הקשה אנחנו מצפים לקבל כרגע בשיחה הזו
        const currentStep = callCounters.get(callId) || 1;
        const expectedKey = `k${currentStep}`;
        const pressedDigit = params[expectedKey];

        // אם המשתמש הקיש ספרה
        if (pressedDigit) {
            const nextStep = currentStep + 1;
            callCounters.set(callId, nextStep);

            // קליטת הצבעה (1-4) אם יש סיבוב פתוח והמספר עדיין לא ענה בו
            if (
                ['1', '2', '3', '4'].includes(String(pressedDigit)) &&
                currentRound.active &&
                !currentRound.responses.has(phone)
            ) {
                const now = Date.now();
                const elapsedMs = Math.max(1, now - currentRound.startTime);

                currentRound.responses.set(phone, {
                    phone,
                    answer: String(pressedDigit),
                    elapsedMs,
                    timestamp: now
                });

                const sorted = getSortedResponses();
                const myEntry = sorted.find((r) => r.phone === phone);

                broadcast({
                    type: 'VOTE_RECEIVED',
                    roundId: currentRound.roundId,
                    vote: myEntry,
                    allVotes: sorted
                });
            }

            // צליל ביפ קצר מובנה של ימות המשיח (m-1006, 0 יחידות) והמתנה להקשה הבאה
            res.type('text/plain; charset=utf-8');
            return res.send(`read=m-1006=k${nextStep},no,1,1,15,No`);
        }

        // כניסה ראשונית לשלוחה: משמיע ביפ מובנה (או f-000 אם הועלה קובץ פתיח לשלוחה)
        res.type('text/plain; charset=utf-8');
        return res.send(`read=m-1006=${expectedKey},no,1,1,15,No`);
    } catch (err) {
        console.error('Yemot endpoint error:', err);
        res.type('text/plain; charset=utf-8');
        return res.send('read=m-1006=k1,no,1,1,15,No');
    }
});

// =====================================================================
// חיבור WebSocket בזמן אמת מול אתר המשחק על המקרן
// =====================================================================
wss.on('connection', (ws) => {
    // שליחת המצב הנוכחי ברגע שהמקרן מתחבר
    try {
        ws.send(JSON.stringify({
            type: 'SYNC_STATE',
            active: currentRound.active,
            roundId: currentRound.roundId,
            allVotes: getSortedResponses()
        }));
    } catch (err) {
        console.error('Sync send error:', err);
    }

    ws.on('message', (rawMsg) => {
        try {
            const data = JSON.parse(rawMsg);

            if (data.type === 'START_ROUND') {
                currentRound = {
                    active: true,
                    roundId: data.roundId || Date.now(),
                    questionTitle: data.questionTitle || '',
                    startTime: Date.now(),
                    correctAnswer: data.correctAnswer ? String(data.correctAnswer) : null,
                    responses: new Map()
                };
                broadcast({
                    type: 'ROUND_STARTED',
                    roundId: currentRound.roundId,
                    startTime: currentRound.startTime
                });
            }

            if (data.type === 'STOP_ROUND') {
                currentRound.active = false;
                broadcast({
                    type: 'ROUND_STOPPED',
                    roundId: currentRound.roundId,
                    allVotes: getSortedResponses()
                });
            }

            // הדמיית הצבעה לבדיקת המערכת מהמקרן לפני הערב
            if (data.type === 'SIMULATE_VOTE' && currentRound.active) {
                const phone = normalizePhone(data.phone);
                if (!currentRound.responses.has(phone)) {
                    const now = Date.now();
                    currentRound.responses.set(phone, {
                        phone,
                        answer: String(data.answer),
                        elapsedMs: Math.max(1, now - currentRound.startTime),
                        timestamp: now
                    });
                    const sorted = getSortedResponses();
                    broadcast({
                        type: 'VOTE_RECEIVED',
                        roundId: currentRound.roundId,
                        vote: sorted.find((r) => r.phone === phone),
                        allVotes: sorted
                    });
                }
            }
        } catch (err) {
            console.error('WebSocket message error:', err);
        }
    });
});

// ניקוי זיכרון של מוני שיחות ישנים כל שעה
setInterval(() => {
    if (callCounters.size > 500) {
        callCounters.clear();
    }
}, 60 * 60 * 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Hanukkah Clicker Server listening on port ${PORT}`);
});