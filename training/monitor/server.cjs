'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TRAINING_DIR = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(TRAINING_DIR, '..');
const DASHBOARD_PATH = path.join(__dirname, 'dashboard.html');
const EIGHT_STATUS_PATH = path.join(TRAINING_DIR, 'logs', 'training_status.json');
const SNOOKER_STATUS_PATH = path.join(TRAINING_DIR, 'snooker', 'logs', 'training_status.json');
const PORT = Number(process.env.TRAINING_MONITOR_PORT || 4173);
const HOST = '127.0.0.1';
const CLI_MODE = process.argv.includes('--snooker')
    ? 'snooker'
    : (process.argv.includes('--eight') ? 'eight' : (process.env.TRAINING_MODE || 'auto'));

function idleStatus(gameMode = 'eight') {
    return {
        schemaVersion: 1,
        gameMode,
        status: 'idle',
        startedAt: null,
        updatedAt: new Date().toISOString(),
        currentStage: 'idle',
        currentStageLabel: '等待训练启动',
        detail: '监控服务已就绪',
        statusMessage: '尚未收到训练状态',
        progress: {
            overall: 0,
            stage: null,
            stageIndeterminate: true
        },
        workload: null,
        events: [],
        logs: []
    };
}

function tryReadJson(filePath) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

function resolveModeAndStatus(requestedMode) {
    const mode = (requestedMode === 'snooker' || requestedMode === 'eight') ? requestedMode : CLI_MODE;
    if (mode === 'snooker') {
        const st = tryReadJson(SNOOKER_STATUS_PATH) || idleStatus('snooker');
        return { mode: 'snooker', statusPath: SNOOKER_STATUS_PATH, status: { gameMode: 'snooker', ...st } };
    }
    if (mode === 'eight') {
        const st = tryReadJson(EIGHT_STATUS_PATH) || idleStatus('eight');
        return { mode: 'eight', statusPath: EIGHT_STATUS_PATH, status: { gameMode: 'eight', ...st } };
    }
    const eightSt = tryReadJson(EIGHT_STATUS_PATH);
    const snkSt = tryReadJson(SNOOKER_STATUS_PATH);
    if (snkSt && (!eightSt || snkSt.status === 'running' && eightSt.status !== 'running')) {
        return { mode: 'snooker', statusPath: SNOOKER_STATUS_PATH, status: { gameMode: 'snooker', ...snkSt } };
    }
    if (snkSt && eightSt) {
        const tSnk = Date.parse(snkSt.updatedAt || 0) || 0;
        const tEight = Date.parse(eightSt.updatedAt || 0) || 0;
        if (tSnk > tEight && eightSt.status !== 'running') {
            return { mode: 'snooker', statusPath: SNOOKER_STATUS_PATH, status: { gameMode: 'snooker', ...snkSt } };
        }
    }
    const chosen = eightSt || idleStatus('eight');
    return { mode: 'eight', statusPath: EIGHT_STATUS_PATH, status: { gameMode: 'eight', ...chosen } };
}

function sendJson(res, statusCode, payload) {
    const body = `${JSON.stringify(payload)}\n`;
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

    if (url.pathname === '/' || url.pathname === '/dashboard.html') {
        try {
            const html = fs.readFileSync(DASHBOARD_PATH);
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'Content-Length': html.length
            });
            res.end(html);
        } catch (error) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Dashboard unavailable: ${error.message}`);
        }
        return;
    }

    if (url.pathname === '/api/status') {
        const reqMode = url.searchParams.get('mode');
        const resolved = resolveModeAndStatus(reqMode);
        sendJson(res, 200, {
            ...resolved.status,
            monitor: {
                activeMode: resolved.mode,
                statusPath: path.relative(PROJECT_ROOT, resolved.statusPath),
                serverTime: new Date().toISOString()
            }
        });
        return;
    }

    if (url.pathname === '/api/health') {
        sendJson(res, 200, { ok: true, serverTime: new Date().toISOString() });
        return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
});

server.listen(PORT, HOST, () => {
    console.log(`[Monitor] http://${HOST}:${PORT}`);
    console.log(`[Monitor] mode=${CLI_MODE} eight=${EIGHT_STATUS_PATH} snooker=${SNOOKER_STATUS_PATH}`);
});

function shutdown() {
    server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
