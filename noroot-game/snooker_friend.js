/* Friend Match Snooker mode unlock & isolated custom server connector.
 * - Opens a lightweight silent lobby WebSocket to 47.108.49.28:18890 right after game login
 *   so room list, online count, and RTT are ready immediately without touching SocketManager
 *   or FightSocketManager.
 * - Connects FightSocketManager to 47.108.49.28:18890 ONLY when entering a Snooker Friend Match
 *   room, leaving all official modes 100% untouched. */
(function (root) {
    'use strict';
    var SERVER_HOST = '47.108.49.28';
    var SERVER_PORT = 18890;
    var SERVER_URL = 'ws://' + SERVER_HOST + ':' + SERVER_PORT;
    var OP_C2S_PING = 24;
    var OP_S2C_PING = 40;
    var OP_C2S_LOGIN = 12546;
    var OP_S2C_LOGIN = 12545;
    var OP_C2S_REQ = 13200;
    var OP_S2C_RESP = 13201;
    var EVT_RESP = 'MSG_S2C_SNK_FRIEND_RESP';
    var MODAL_ID = 'pool-guide-snooker-friend-modal';
    var BADGE_ID = 'pool-guide-snooker-room-badge';
    var CHAT_BTN_ID = 'pool-guide-snooker-chat-btn';
    var CHAT_PANEL_ID = 'pool-guide-snooker-chat-panel';
    var CHAT_TOAST_ID = 'pool-guide-snooker-chat-toast';
    var QUICK_PHRASES = ['好球！', '漂亮', '失误了', '快点出杆', '再来一局'];

    var state = {
        attached: false,
        active: false,
        inRoom: false,
        roomId: 0,
        lastRoomId: 0,
        chairId: 0,
        tipsView: null,
        modal: null,
        badge: null,
        statusEl: null,
        listEl: null,
        roomInput: null,
        fuzhuChk: null,
        turnSel: null,
        busy: false,
        pendingReq: null,
        pendingDispatch: null,
        pendingTimer: null,
        chatOpen: false,
        chatUnread: 0,
        chatMessages: [],
        chatBtn: null,
        chatBadgeEl: null,
        chatPanel: null,
        chatListEl: null,
        chatInput: null,
        chatToast: null,
        chatToastTimer: null
    };

    var pre = {
        ws: null,
        connected: false,
        loggedIn: false,
        connecting: false,
        userId: 0,
        rttMs: null,
        onlineUsers: 0,
        rooms: [],
        pingSentAt: 0,
        pingTimer: null,
        reconnectTimer: null,
        reconnectDelay: 3000,
        listCallbackPending: false
    };

    function safeInt(value, fallback) {
        var n = Number(value);
        return isFinite(n) ? Math.floor(n) : (fallback || 0);
    }

    function safeStr(value, fallback) {
        if (value === undefined || value === null) { return fallback || ''; }
        return String(value);
    }

    function getLoggedInUserId() {
        var u = root.MainUser && root.MainUser.instance;
        var id = u ? safeInt(u.id, 0) : 0;
        return id > 0 ? id : 0;
    }

    function collectProfile() {
        var u = root.MainUser && root.MainUser.instance;
        if (!u) {
            return {
                id: 0,
                nickname: '斯诺克玩家',
                head: 'head0',
                headFrame: '',
                sex: 1,
                level: 1,
                coins: 0,
                gems: 0,
                usingCubeId: 90001,
                curCueLevel: 1,
                cueStar: 0,
                curCueColor: 0,
                cueTipLine: 300,
                cueSpin: 400,
                cueForce: 500,
                cueTime: 0,
                ball8ID: 10001,
                ball8Cup: 0,
                ballTSCup: 0,
                ballSnkCup: 0,
                vipLevel: 0,
                country: '',
                province: '',
                city: '',
                superTime: 0,
                totalNum: 0,
                totalWin: 0,
                skin: {}
            };
        }
        return {
            id: safeInt(u.id, 0),
            nickname: safeStr(u.nickname, '斯诺克玩家'),
            head: safeStr(u.head, 'head0'),
            headFrame: safeStr(u.headFrame, ''),
            sex: safeInt(u.sex, 1),
            level: safeInt(u.level, 1),
            coins: safeInt(u.coins, 0),
            gems: safeInt(u.gems, 0),
            usingCubeId: safeInt(u.usingCubeId, 90001) || 90001,
            curCueLevel: safeInt(u._curCueLevel, 1),
            cueStar: safeInt(u.cueStar, 0),
            curCueColor: safeInt(u._curCueColor, 0),
            cueTipLine: safeInt(u.cueTipLine, 300) || 300,
            cueSpin: safeInt(u.cueSpin, 400) || 400,
            cueForce: safeInt(u.cueForce, 500) || 500,
            cueTime: safeInt(u._cueTime, 0),
            ball8ID: safeInt(u.ball8ID, 10001),
            ball8Cup: safeInt(u.ball8Cup, 0),
            ballTSCup: safeInt(u.ballTSCup, 0),
            ballSnkCup: safeInt(u.ballSnkCup, 0),
            vipLevel: safeInt(u.vipLevel, 0),
            country: safeStr(u.country, ''),
            province: safeStr(u.province, ''),
            city: safeStr(u.city, ''),
            superTime: safeInt(u.superTime, 0),
            totalNum: safeInt(u.totalNum, 0),
            totalWin: safeInt(u.totalWin, 0),
            skin: {
                ballSKin: safeInt(u.ballSKin, 0),
                lineSkin: safeInt(u.lineSkin, 0),
                tableFrame: safeInt(u.tableFrame, 0),
                tableCloth: safeInt(u.tableCloth, 0),
                tableClothPattern: safeInt(u.tableClothPattern, 0),
                tableWithinLight: safeInt(u.tableWithinLight, 0),
                tableOutLight: safeInt(u.tableOutLight, 0)
            }
        };
    }

    /* ---------- Minimal binary encoder/decoder for preConn WebSocket ---------- */
    function utf8Encode(str) {
        var s = String(str || '');
        var out = [];
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
            } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
                var c2 = s.charCodeAt(++i);
                var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
                out.push(
                    0xf0 | (cp >> 18),
                    0x80 | ((cp >> 12) & 0x3f),
                    0x80 | ((cp >> 6) & 0x3f),
                    0x80 | (cp & 0x3f)
                );
            } else {
                out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
            }
        }
        return out;
    }

    function utf8Decode(bytes, start, len) {
        var out = '';
        var end = Math.min(bytes.length, start + len);
        var i = start;
        while (i < end) {
            var b0 = bytes[i++];
            if (b0 < 0x80) {
                out += String.fromCharCode(b0);
            } else if ((b0 & 0xe0) === 0xc0 && i < end) {
                var b1 = bytes[i++];
                out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
            } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
                var b2 = bytes[i++];
                var b3 = bytes[i++];
                out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
            } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
                var c1 = bytes[i++];
                var c2 = bytes[i++];
                var c3 = bytes[i++];
                var cp = (((b0 & 0x07) << 18) | ((c1 & 0x3f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f)) - 0x10000;
                out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
            }
        }
        return out;
    }

    function buildC2SFrame(code, bodyBytes) {
        var bodyLen = bodyBytes ? bodyBytes.length : 0;
        var arr = new Uint8Array(4 + bodyLen);
        arr[0] = bodyLen & 0xff;
        arr[1] = (bodyLen >> 8) & 0xff;
        arr[2] = code & 0xff;
        arr[3] = (code >> 8) & 0xff;
        for (var i = 0; i < bodyLen; i++) {
            arr[4 + i] = bodyBytes[i];
        }
        return arr.buffer;
    }

    function encodeUtfBody(str) {
        var utf = utf8Encode(str);
        var arr = new Uint8Array(2 + utf.length);
        arr[0] = utf.length & 0xff;
        arr[1] = (utf.length >> 8) & 0xff;
        for (var i = 0; i < utf.length; i++) {
            arr[2 + i] = utf[i];
        }
        return arr;
    }

    function encodePingBody(clientMs, lastRtt) {
        var hasRtt = typeof lastRtt === 'number' && isFinite(lastRtt) && lastRtt >= 0;
        var arr = new Uint8Array(hasRtt ? 8 : 4);
        var dv = new DataView(arr.buffer);
        dv.setInt32(0, clientMs | 0, true);
        if (hasRtt) {
            dv.setInt32(4, Math.floor(lastRtt) | 0, true);
        }
        return arr;
    }

    /* ---------- Silent Login-Time Pre-Connector (preConn) ---------- */
    function clearPreTimers() {
        if (pre.pingTimer) {
            try { root.clearTimeout(pre.pingTimer); } catch (ignored) {}
            pre.pingTimer = null;
        }
        if (pre.reconnectTimer) {
            try { root.clearTimeout(pre.reconnectTimer); } catch (ignored) {}
            pre.reconnectTimer = null;
        }
    }

    function preSend(code, bodyBytes) {
        if (!pre.ws || pre.ws.readyState !== 1) { return false; }
        try {
            pre.ws.send(buildC2SFrame(code, bodyBytes));
            return true;
        } catch (ignored) {
            return false;
        }
    }

    function preSendHello() {
        var payload = {
            action: 'hello',
            role: 'lobby',
            isOpenNew: root.BaseDef ? safeInt(root.BaseDef.isOpenNew, 0) : 0,
            rttMs: pre.rttMs,
            profile: collectProfile()
        };
        return preSend(OP_C2S_REQ, encodeUtfBody(JSON.stringify(payload)));
    }

    function preSendList() {
        var payload = {
            action: 'list',
            role: 'lobby',
            isOpenNew: root.BaseDef ? safeInt(root.BaseDef.isOpenNew, 0) : 0,
            rttMs: pre.rttMs,
            profile: collectProfile()
        };
        return preSend(OP_C2S_REQ, encodeUtfBody(JSON.stringify(payload)));
    }

    function schedulePrePing() {
        if (pre.pingTimer) {
            try { root.clearTimeout(pre.pingTimer); } catch (ignored) {}
            pre.pingTimer = null;
        }
        if (!pre.connected) { return; }
        pre.pingTimer = root.setTimeout(function () {
            pre.pingTimer = null;
            if (!pre.connected) { return; }
            pre.pingSentAt = Date.now();
            preSend(OP_C2S_PING, encodePingBody(pre.pingSentAt & 0x7fffffff, pre.rttMs));
            schedulePrePing();
        }, 15000);
    }

    function schedulePreReconnect() {
        if (pre.reconnectTimer || pre.connected || pre.connecting) { return; }
        if (!getLoggedInUserId() && !state.modal) { return; }
        var delay = pre.reconnectDelay;
        pre.reconnectDelay = Math.min(15000, Math.floor(pre.reconnectDelay * 1.5));
        pre.reconnectTimer = root.setTimeout(function () {
            pre.reconnectTimer = null;
            ensurePreConnect();
        }, delay);
    }

    function formatPreConnectedStatus() {
        var parts = ['已连接专服'];
        if (pre.rttMs !== null) { parts.push('延迟 ' + pre.rttMs + 'ms'); }
        if (pre.onlineUsers > 0) { parts.push('在线 ' + pre.onlineUsers + ' 人'); }
        parts.push('等待房间 ' + (pre.rooms ? pre.rooms.length : 0) + ' 个');
        return parts.join(' · ');
    }

    function handlePreMessage(arrayBuffer) {
        if (!arrayBuffer || arrayBuffer.byteLength < 6) { return; }
        var dv = new DataView(arrayBuffer);
        var code = dv.getInt16(4, true);
        var bytes = new Uint8Array(arrayBuffer, 6);

        if (code === OP_S2C_LOGIN) {
            pre.loggedIn = true;
            pre.pingSentAt = Date.now();
            preSend(OP_C2S_PING, encodePingBody(pre.pingSentAt & 0x7fffffff, pre.rttMs));
            preSendHello();
            schedulePrePing();
            return;
        }

        if (code === OP_S2C_PING) {
            if (pre.pingSentAt > 0) {
                pre.rttMs = Math.max(1, Date.now() - pre.pingSentAt);
                pre.pingSentAt = 0;
                if (state.modal && !state.busy) {
                    setStatus(formatPreConnectedStatus(), false);
                }
            }
            return;
        }

        if (code === OP_S2C_RESP && bytes.length >= 2) {
            var strLen = bytes[0] | (bytes[1] << 8);
            var jsonStr = utf8Decode(bytes, 2, strLen);
            var data;
            try { data = JSON.parse(jsonStr); } catch (ignored) { return; }
            if (!data || !data.ok) { return; }
            if (typeof data.onlineUsers === 'number') {
                pre.onlineUsers = data.onlineUsers;
            }
            if (Array.isArray(data.rooms)) {
                pre.rooms = data.rooms;
            }
            if (state.modal && !state.busy) {
                renderRoomList(pre.rooms);
                setStatus(formatPreConnectedStatus(), false);
            }
            pre.listCallbackPending = false;
        }
    }

    function ensurePreConnect() {
        var uid = getLoggedInUserId();
        if (!uid && !state.modal) { return; }
        if (typeof root.WebSocket !== 'function') { return; }

        if (pre.connected && pre.ws && pre.ws.readyState === 1) {
            if (uid && pre.userId !== uid) {
                pre.userId = uid;
                preSend(OP_C2S_LOGIN, encodeUtfBody(String(uid)));
            }
            return;
        }
        if (pre.connecting) { return; }

        clearPreTimers();
        pre.connecting = true;
        pre.connected = false;
        pre.loggedIn = false;
        pre.userId = uid;

        var ws;
        try {
            ws = new root.WebSocket(SERVER_URL);
            ws.binaryType = 'arraybuffer';
        } catch (ignored) {
            pre.connecting = false;
            schedulePreReconnect();
            return;
        }
        pre.ws = ws;

        ws.onopen = function () {
            if (pre.ws !== ws) { return; }
            pre.connecting = false;
            pre.connected = true;
            pre.reconnectDelay = 3000;
            var curUid = getLoggedInUserId() || pre.userId || 0;
            pre.userId = curUid;
            preSend(OP_C2S_LOGIN, encodeUtfBody(String(curUid)));
        };

        ws.onmessage = function (ev) {
            if (pre.ws !== ws) { return; }
            if (ev && ev.data) {
                var ab = ev.data;
                if (ab.buffer && typeof ab.byteOffset === 'number' && typeof ab.byteLength === 'number') {
                    ab = ab.buffer.slice(ab.byteOffset, ab.byteOffset + ab.byteLength);
                }
                if (typeof ab.byteLength === 'number') {
                    handlePreMessage(ab);
                }
            }
        };

        ws.onerror = function () {
            if (pre.ws !== ws) { return; }
            pre.connecting = false;
            pre.connected = false;
            pre.loggedIn = false;
            if (state.modal && !state.busy) {
                setStatus('斯诺克专服重连中 (' + SERVER_HOST + ':' + SERVER_PORT + ') ...', true);
            }
        };

        ws.onclose = function () {
            if (pre.ws !== ws) { return; }
            pre.ws = null;
            pre.connecting = false;
            pre.connected = false;
            pre.loggedIn = false;
            clearPreTimers();
            schedulePreReconnect();
        };
    }

    function closePreConnect() {
        clearPreTimers();
        pre.connecting = false;
        pre.connected = false;
        pre.loggedIn = false;
        if (pre.ws) {
            var old = pre.ws;
            pre.ws = null;
            try { old.close(); } catch (ignored) {}
        }
    }

    /* ---------- UI & Battle Socket Helpers ---------- */
    function clearPendingTimer() {
        if (state.pendingTimer) {
            try { root.clearTimeout(state.pendingTimer); } catch (ignored) {}
            state.pendingTimer = null;
        }
    }

    function setStatus(text, isError) {
        if (!state.statusEl) { return; }
        state.statusEl.textContent = text || '';
        state.statusEl.style.color = isError ? '#ff8a80' : '#ffd573';
    }

    function removeElement(el) {
        if (el && el.parentNode) {
            try { el.parentNode.removeChild(el); } catch (ignored) {}
        }
    }

    function hideBadge() {
        removeElement(state.badge);
        state.badge = null;
    }

    function stopEvent(ev) {
        if (ev && ev.stopPropagation) { ev.stopPropagation(); }
    }

    function formatChatTime(ts) {
        var d = new Date(ts || Date.now());
        var h = d.getHours();
        var m = d.getMinutes();
        return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    }

    function clearChatToast() {
        if (state.chatToastTimer) {
            try { root.clearTimeout(state.chatToastTimer); } catch (ignored) {}
            state.chatToastTimer = null;
        }
        removeElement(state.chatToast);
        state.chatToast = null;
    }

    function destroyChatUI() {
        clearChatToast();
        removeElement(state.chatPanel);
        removeElement(state.chatBtn);
        state.chatPanel = null;
        state.chatListEl = null;
        state.chatInput = null;
        state.chatBtn = null;
        state.chatBadgeEl = null;
        state.chatOpen = false;
        state.chatUnread = 0;
        state.chatMessages = [];
    }

    function updateChatBadge() {
        if (!state.chatBadgeEl) { return; }
        if (state.chatUnread > 0 && !state.chatOpen) {
            state.chatBadgeEl.textContent = state.chatUnread > 99 ? '99+' : String(state.chatUnread);
            state.chatBadgeEl.style.display = 'inline-block';
        } else {
            state.chatBadgeEl.textContent = '';
            state.chatBadgeEl.style.display = 'none';
        }
    }

    function showChatToast(sender, text, isError) {
        if (!root.document || !root.document.body) { return; }
        clearChatToast();
        var doc = root.document;
        var toast = doc.createElement('div');
        toast.id = CHAT_TOAST_ID;
        toast.style.cssText = 'position:fixed;left:88px;bottom:48px;z-index:2147483641;pointer-events:none;' +
            'max-width:min(320px,70vw);padding:6px 11px;border-radius:12px;' +
            'background:rgba(10,20,32,0.88);border:1px solid ' + (isError ? 'rgba(255,110,122,0.65)' : 'rgba(245,198,92,0.55)') + ';' +
            'color:' + (isError ? '#ff9aa4' : '#f3f8fc') + ';font:600 12px/1.35 sans-serif;' +
            'box-shadow:0 4px 14px rgba(0,0,0,0.45);word-break:break-word;';
        toast.textContent = sender ? (sender + '：' + text) : text;
        doc.body.appendChild(toast);
        state.chatToast = toast;
        state.chatToastTimer = root.setTimeout(function () {
            state.chatToastTimer = null;
            removeElement(state.chatToast);
            state.chatToast = null;
        }, 4500);
    }

    function renderChatMessages() {
        if (!state.chatListEl || !root.document) { return; }
        var doc = root.document;
        while (state.chatListEl.firstChild) {
            state.chatListEl.removeChild(state.chatListEl.firstChild);
        }
        var myId = getLoggedInUserId();
        if (!state.chatMessages.length) {
            var empty = doc.createElement('div');
            empty.textContent = '暂无消息，打字或点下方快捷短语和好友聊天';
            empty.style.cssText = 'color:#8aa4bc;font:11.5px/1.5 sans-serif;text-align:center;padding:18px 6px;';
            state.chatListEl.appendChild(empty);
            return;
        }
        for (var i = 0; i < state.chatMessages.length; i++) {
            var m = state.chatMessages[i];
            var isMine = (myId && m.userId === myId) || (state.chairId && m.chairId === state.chairId);
            var row = doc.createElement('div');
            row.style.cssText = 'display:flex;flex-direction:column;margin-bottom:6px;align-items:' + (isMine ? 'flex-end' : 'flex-start') + ';';

            var meta = doc.createElement('div');
            meta.style.cssText = 'font:10.5px/1.2 sans-serif;color:#8ba4bc;margin-bottom:2px;';
            meta.textContent = (isMine ? '我' : (m.nickname || '好友')) + ' ' + formatChatTime(m.ts);
            row.appendChild(meta);

            var bubble = doc.createElement('div');
            bubble.style.cssText = 'max-width:85%;padding:5px 9px;border-radius:10px;font:12.5px/1.35 sans-serif;word-break:break-word;' +
                (isMine
                    ? 'background:rgba(240,185,73,0.22);border:1px solid rgba(240,185,73,0.5);color:#fff6dc;'
                    : 'background:rgba(46,120,185,0.28);border:1px solid rgba(114,190,255,0.35);color:#eef6fd;');
            bubble.textContent = m.text;
            row.appendChild(bubble);
            state.chatListEl.appendChild(row);
        }
        try { state.chatListEl.scrollTop = state.chatListEl.scrollHeight; } catch (ignored) {}
    }

    function sendChatText(rawText) {
        var text = String(rawText || '').replace(/[\r\n\t]+/g, ' ').trim();
        if (!text) { return; }
        if (text.length > 80) { text = text.slice(0, 80); }
        var fsm = root.FightSocketManager && root.FightSocketManager.instance;
        if (!state.active || !state.inRoom || !fsm || !fsm.connected || typeof root.PackageOut !== 'function') {
            showChatToast('', '当前未连接到房间，无法发送', true);
            return;
        }
        try {
            var pkg = new root.PackageOut();
            pkg.writeUTF(JSON.stringify({ action: 'chat', text: text }));
            fsm.send(OP_C2S_REQ, pkg);
            if (state.chatInput) { state.chatInput.value = ''; }
        } catch (err) {
            showChatToast('', '发送失败: ' + String(err), true);
        }
    }

    function setChatOpen(open) {
        state.chatOpen = !!open;
        if (state.chatOpen) {
            state.chatUnread = 0;
            clearChatToast();
            updateChatBadge();
            if (!state.chatPanel) {
                buildChatPanel();
            }
            if (state.chatPanel) {
                state.chatPanel.style.display = 'flex';
                renderChatMessages();
            }
        } else if (state.chatPanel) {
            state.chatPanel.style.display = 'none';
            if (state.chatInput && typeof state.chatInput.blur === 'function') {
                try { state.chatInput.blur(); } catch (ignored) {}
            }
        }
        updateChatBadge();
    }

    function buildChatPanel() {
        if (!root.document || !root.document.body || state.chatPanel) { return; }
        var doc = root.document;
        // Anchored near top-center so Android landscape soft keyboard never covers input!
        var panel = doc.createElement('div');
        panel.id = CHAT_PANEL_ID;
        panel.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483644;' +
            'width:min(410px,88vw);display:none;flex-direction:column;border-radius:12px;' +
            'background:rgba(12,23,36,0.95);border:1px solid rgba(240,185,73,0.6);' +
            'box-shadow:0 12px 32px rgba(0,0,0,0.62);color:#f1f6fb;padding:10px 12px;box-sizing:border-box;font-family:sans-serif;';
        panel.addEventListener('click', stopEvent);
        panel.addEventListener('mousedown', stopEvent);
        panel.addEventListener('touchstart', stopEvent);

        var head = doc.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
        var title = doc.createElement('span');
        title.textContent = '好友斯诺克聊天 · 房号 ' + state.roomId;
        title.style.cssText = 'font:700 13px/1.2 sans-serif;color:#ffd573;';
        var closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = '收起';
        closeBtn.style.cssText = 'border:1px solid rgba(255,255,255,0.22);border-radius:7px;padding:3px 10px;cursor:pointer;' +
            'background:rgba(255,255,255,0.08);color:#e6eff8;font:600 11.5px/1.2 sans-serif;';
        closeBtn.addEventListener('click', function (ev) { stopEvent(ev); setChatOpen(false); });
        head.appendChild(title);
        head.appendChild(closeBtn);
        panel.appendChild(head);

        var list = doc.createElement('div');
        list.style.cssText = 'height:115px;overflow-y:auto;padding:6px 8px;margin-bottom:7px;border-radius:8px;' +
            'background:rgba(6,13,22,0.68);border:1px solid rgba(255,255,255,0.08);box-sizing:border-box;';
        state.chatListEl = list;
        panel.appendChild(list);

        var quickRow = doc.createElement('div');
        quickRow.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px;';
        for (var qi = 0; qi < QUICK_PHRASES.length; qi++) {
            (function (phrase) {
                var chip = doc.createElement('button');
                chip.type = 'button';
                chip.textContent = phrase;
                chip.style.cssText = 'border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:3px 8px;cursor:pointer;' +
                    'background:rgba(255,255,255,0.06);color:#d7e7f5;font:11px/1.2 sans-serif;';
                chip.addEventListener('click', function (ev) {
                    stopEvent(ev);
                    sendChatText(phrase);
                });
                quickRow.appendChild(chip);
            }(QUICK_PHRASES[qi]));
        }
        panel.appendChild(quickRow);

        var formRow = doc.createElement('div');
        formRow.style.cssText = 'display:flex;gap:6px;';
        var input = doc.createElement('input');
        input.type = 'text';
        input.maxLength = 80;
        input.placeholder = '输入聊天内容...';
        input.style.cssText = 'flex:1;min-width:0;border-radius:8px;padding:7px 10px;border:1px solid rgba(255,255,255,0.24);' +
            'background:#0a1522;color:#fff;font:13px/1.2 sans-serif;outline:none;';
        input.addEventListener('keydown', function (ev) {
            stopEvent(ev);
            if (ev && (ev.key === 'Enter' || ev.keyCode === 13)) {
                sendChatText(input.value);
            }
        });
        input.addEventListener('keyup', stopEvent);
        state.chatInput = input;
        formRow.appendChild(input);

        var sendBtn = doc.createElement('button');
        sendBtn.type = 'button';
        sendBtn.textContent = '发送';
        sendBtn.style.cssText = 'flex-shrink:0;border:none;border-radius:8px;padding:7px 14px;cursor:pointer;' +
            'background:linear-gradient(180deg,#f6c85f 0%,#d99a26 100%);color:#1b1203;font:700 12.5px/1.2 sans-serif;';
        sendBtn.addEventListener('click', function (ev) {
            stopEvent(ev);
            sendChatText(input.value);
        });
        formRow.appendChild(sendBtn);
        panel.appendChild(formRow);

        doc.body.appendChild(panel);
        state.chatPanel = panel;
    }

    function mountChatButton() {
        if (!root.document || !root.document.body) { return; }
        if (state.chatBtn) { return; }
        var doc = root.document;
        var btn = doc.createElement('button');
        btn.id = CHAT_BTN_ID;
        btn.type = 'button';
        btn.style.cssText = 'position:fixed;left:88px;bottom:8px;z-index:2147483642;' +
            'display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:16px;cursor:pointer;' +
            'background:rgba(13,25,38,0.9);border:1px solid rgba(245,198,92,0.6);' +
            'color:#ffe194;font:700 12px/1.1 sans-serif;box-shadow:0 4px 12px rgba(0,0,0,0.45);';

        var lbl = doc.createElement('span');
        lbl.textContent = '聊天';
        btn.appendChild(lbl);

        var badge = doc.createElement('span');
        badge.style.cssText = 'display:none;min-width:15px;padding:1px 5px;border-radius:999px;' +
            'background:#ff4d5a;color:#fff;font:700 10px/1.2 sans-serif;text-align:center;';
        state.chatBadgeEl = badge;
        btn.appendChild(badge);

        btn.addEventListener('touchstart', stopEvent);
        btn.addEventListener('mousedown', stopEvent);
        btn.addEventListener('click', function (ev) {
            stopEvent(ev);
            setChatOpen(!state.chatOpen);
        });
        doc.body.appendChild(btn);
        state.chatBtn = btn;
        updateChatBadge();
    }

    function appendChatMessage(msg, isHistory) {
        if (!msg || !msg.text) { return; }
        for (var i = 0; i < state.chatMessages.length; i++) {
            if (msg.id && state.chatMessages[i].id === msg.id) { return; }
        }
        state.chatMessages.push(msg);
        if (state.chatMessages.length > 50) {
            state.chatMessages.shift();
        }
        if (state.chatOpen) {
            renderChatMessages();
        } else if (!isHistory) {
            var myId = getLoggedInUserId();
            var isMine = (myId && msg.userId === myId) || (state.chairId && msg.chairId === state.chairId);
            if (!isMine) {
                state.chatUnread += 1;
                updateChatBadge();
            }
            showChatToast(isMine ? '我' : (msg.nickname || '好友'), msg.text, false);
        }
    }

    function showRoomBadge(roomId, subText) {
        if (!root.document || !root.document.body) { return; }
        hideBadge();
        var doc = root.document;
        var box = doc.createElement('div');
        box.id = BADGE_ID;
        box.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483640;' +
            'display:flex;align-items:center;gap:8px;padding:6px 12px;border-radius:18px;' +
            'background:rgba(13,25,38,0.92);border:1px solid rgba(255,213,115,0.65);' +
            'color:#fff;font:600 13px/1.2 sans-serif;box-shadow:0 4px 14px rgba(0,0,0,0.45);';

        var label = doc.createElement('span');
        label.textContent = '斯诺克房号 ' + roomId + (subText ? (' · ' + subText) : '');
        box.appendChild(label);

        var copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.textContent = '复制房号';
        copyBtn.style.cssText = 'border:none;border-radius:12px;padding:4px 9px;cursor:pointer;' +
            'background:#f0b949;color:#1b1507;font:700 12px/1.1 sans-serif;';
        copyBtn.addEventListener('click', function (ev) {
            if (ev && ev.stopPropagation) { ev.stopPropagation(); }
            copyText(String(roomId), copyBtn);
        });
        box.appendChild(copyBtn);

        doc.body.appendChild(box);
        state.badge = box;
    }

    function copyText(text, btn) {
        try {
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                root.navigator.clipboard.writeText(text);
                if (btn) { btn.textContent = '已复制'; }
                return;
            }
        } catch (ignored) {}
        try {
            var doc = root.document;
            var ta = doc.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
            doc.body.appendChild(ta);
            if (ta.select) { ta.select(); }
            if (doc.execCommand) { doc.execCommand('copy'); }
            doc.body.removeChild(ta);
            if (btn) { btn.textContent = '已复制'; }
        } catch (ignored) {
            if (btn) { btn.textContent = text; }
        }
    }

    function disconnectBattleServer() {
        clearPendingTimer();
        state.pendingReq = null;
        state.pendingDispatch = null;
        state.busy = false;
        var wasActive = state.active;
        state.active = false;
        state.inRoom = false;
        state.roomId = 0;
        state.chairId = 0;
        hideBadge();
        destroyChatUI();
        if (wasActive && root.GameModel && root.GameModel.instance) {
            try {
                var gm = root.GameModel.instance;
                if (gm._ip === SERVER_HOST && Number(gm._port) === SERVER_PORT) {
                    if (typeof gm.disconnect === 'function') { gm.disconnect(); }
                    gm._ip = '';
                    gm._port = 0;
                }
            } catch (ignored) {}
        }
    }

    function closeModal(keepBattleConnection) {
        clearPendingTimer();
        state.pendingReq = null;
        state.pendingDispatch = null;
        state.busy = false;
        removeElement(state.modal);
        state.modal = null;
        state.statusEl = null;
        state.listEl = null;
        state.roomInput = null;
        state.fuzhuChk = null;
        state.turnSel = null;
        state.tipsView = null;
        if (!keepBattleConnection && !state.inRoom) {
            disconnectBattleServer();
        }
    }

    function sendBattleRequest(payload) {
        var fsm = root.FightSocketManager && root.FightSocketManager.instance;
        var gm = root.GameModel && root.GameModel.instance;
        if (!fsm || !gm || typeof root.PackageOut !== 'function') {
            setStatus('游戏网络模块尚未就绪', true);
            return;
        }
        if (state.busy) { return; }
        attachFightSocketListeners();
        state.busy = true;
        state.active = true;
        state.pendingReq = payload;

        var fullReq = {
            action: payload.action,
            roomId: payload.roomId || 0,
            isFuzhu: payload.isFuzhu !== false,
            turnTime: payload.turnTime || 45,
            isOpenNew: root.BaseDef ? safeInt(root.BaseDef.isOpenNew, 0) : 0,
            rttMs: pre.rttMs,
            profile: collectProfile()
        };

        var dispatched = false;
        function dispatchNow() {
            if (dispatched || !state.active || !fsm.connected) { return; }
            dispatched = true;
            state.pendingDispatch = null;
            try {
                var pkg = new root.PackageOut();
                pkg.writeUTF(JSON.stringify(fullReq));
                fsm.send(OP_C2S_REQ, pkg);
            } catch (err) {
                state.busy = false;
                clearPendingTimer();
                setStatus('发送请求失败: ' + String(err), true);
            }
        }
        state.pendingDispatch = dispatchNow;

        clearPendingTimer();
        state.pendingTimer = root.setTimeout(function () {
            state.pendingTimer = null;
            if (state.busy) {
                state.busy = false;
                state.pendingReq = null;
                state.pendingDispatch = null;
                setStatus('进入房间超时，请重试', true);
            }
        }, 10000);

        if (fsm.connected && gm._ip === SERVER_HOST && Number(gm._port) === SERVER_PORT && gm._isLoginSuccess) {
            dispatchNow();
            return;
        }

        setStatus('正在进入斯诺克房间 ...', false);
        try {
            if (fsm.connected && (gm._ip !== SERVER_HOST || Number(gm._port) !== SERVER_PORT)) {
                gm.disconnect();
            }
            // IMPORTANT: Call gm.login() BEFORE gm.addLoginSuccessCB()!
            // GameModel.prototype.login() calls this.disconnect() -> clearLoginSuccessCB()
            // whenever _ip/_port changes, which would wipe callbacks registered beforehand.
            gm.login(SERVER_HOST, SERVER_PORT, 0);
            if (!dispatched) {
                gm.addLoginSuccessCB(dispatchNow, [], null);
            }
        } catch (err) {
            state.busy = false;
            state.pendingDispatch = null;
            clearPendingTimer();
            setStatus('连接失败: ' + String(err), true);
        }
    }

    function requestRoomList() {
        ensurePreConnect();
        if (pre.connected && pre.loggedIn) {
            setStatus('正在刷新房间列表 ...', false);
            preSendList();
        } else {
            pre.listCallbackPending = true;
            setStatus('正在连接斯诺克专服 ' + SERVER_HOST + ' ...', false);
        }
    }

    function renderRoomList(rooms) {
        if (!state.listEl || !root.document) { return; }
        var doc = root.document;
        while (state.listEl.firstChild) {
            state.listEl.removeChild(state.listEl.firstChild);
        }
        if (!rooms || !rooms.length) {
            var empty = doc.createElement('div');
            empty.textContent = '暂无等待中的房间，可点击左侧创建';
            empty.style.cssText = 'color:#9cb3c9;font:12px/1.5 sans-serif;text-align:center;padding:12px 4px;';
            state.listEl.appendChild(empty);
            return;
        }
        for (var i = 0; i < rooms.length; i++) {
            (function (rm) {
                var row = doc.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;' +
                    'padding:6px 8px;margin-bottom:6px;border-radius:8px;background:rgba(255,255,255,0.06);' +
                    'border:1px solid rgba(255,255,255,0.1);';

                var info = doc.createElement('div');
                info.style.cssText = 'font:12px/1.3 sans-serif;color:#eef4fa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
                info.textContent = '房号 ' + rm.roomId + ' · ' + (rm.hostName || '玩家') + (rm.isFuzhu ? ' · 有辅助' : ' · 无辅助');
                row.appendChild(info);

                var btn = doc.createElement('button');
                btn.type = 'button';
                btn.textContent = '加入';
                btn.style.cssText = 'flex-shrink:0;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;' +
                    'background:#2ecc71;color:#082112;font:700 12px/1.1 sans-serif;';
                btn.addEventListener('click', function (ev) {
                    if (ev && ev.stopPropagation) { ev.stopPropagation(); }
                    sendBattleRequest({ action: 'join', roomId: rm.roomId });
                });
                row.appendChild(btn);
                state.listEl.appendChild(row);
            }(rooms[i]));
        }
    }

    function onServerResp(e) {
        if (!state.active) { return; }

        var data;
        try {
            var raw = e && e.data && typeof e.data.readUTF === 'function' ? e.data.readUTF() : '';
            data = JSON.parse(raw);
        } catch (err) {
            clearPendingTimer();
            state.busy = false;
            state.pendingReq = null;
            state.pendingDispatch = null;
            setStatus('服务器响应解析失败', true);
            return;
        }

        if (data && data.action === 'chat') {
            if (data.ok && data.message) {
                appendChatMessage(data.message, false);
            } else if (!data.ok && data.error) {
                showChatToast('', data.error, true);
            }
            return;
        }

        if (data && data.action === 'chat_history') {
            if (data.ok && Array.isArray(data.messages)) {
                for (var hi = 0; hi < data.messages.length; hi++) {
                    appendChatMessage(data.messages[hi], true);
                }
                if (state.chatOpen) { renderChatMessages(); }
            }
            return;
        }

        clearPendingTimer();
        state.busy = false;
        state.pendingReq = null;
        state.pendingDispatch = null;

        if (!data || !data.ok) {
            setStatus((data && data.error) || '操作失败', true);
            return;
        }

        if (data.action === 'list') {
            pre.rooms = data.rooms || [];
            if (typeof data.onlineUsers === 'number') { pre.onlineUsers = data.onlineUsers; }
            renderRoomList(pre.rooms);
            setStatus(formatPreConnectedStatus(), false);
            return;
        }

        if (data.action === 'create' || data.action === 'join' || data.action === 'quick') {
            state.inRoom = true;
            state.roomId = safeInt(data.roomId, 0);
            state.lastRoomId = state.roomId;
            state.chairId = safeInt(data.chairId, 1);
            var tips = state.tipsView;
            closeModal(true);
            if (tips && typeof tips.close === 'function') {
                try { tips.close(); } catch (ignored) {}
            }
            showRoomBadge(state.roomId, state.chairId === 1 ? '等待好友加入' : '请点击准备');
            mountChatButton();
        }
    }

    function onFightLoginEvent() {
        if (!state.active || !state.pendingDispatch) { return; }
        var fn = state.pendingDispatch;
        fn();
    }

    function onFightSocketErrorOrClose() {
        if (!state.active) { return; }
        if (state.modal && !state.inRoom) {
            clearPendingTimer();
            state.busy = false;
            state.pendingReq = null;
            state.pendingDispatch = null;
            if (root.GameModel && root.GameModel.instance && typeof root.GameModel.instance.clearReconnect === 'function') {
                try { root.GameModel.instance.clearReconnect(); } catch (ignored) {}
            }
            setStatus('无法连接斯诺克专服 (' + SERVER_HOST + ':' + SERVER_PORT + ')', true);
        }
    }

    function onFightSnkEndGame(e) {
        if (!state.active) { return; }
        hideBadge();
        if (root.GameModel && root.GameModel.instance && typeof root.GameModel.instance.onSnkGameEnd === 'function') {
            root.GameModel.instance.onSnkGameEnd(e);
        }
    }

    function openLobbyModal(tipsView) {
        if (!root.document || !root.document.body) { return; }
        attachFightSocketListeners();
        closeModal(false);
        state.tipsView = tipsView || null;

        var doc = root.document;
        var backdrop = doc.createElement('div');
        backdrop.id = MODAL_ID;
        backdrop.style.cssText = 'position:fixed;inset:0;z-index:2147483645;display:flex;align-items:center;' +
            'justify-content:center;background:rgba(4,10,18,0.72);font-family:sans-serif;';

        var panel = doc.createElement('div');
        panel.style.cssText = 'width:min(560px,92vw);max-height:88vh;overflow:auto;border-radius:14px;' +
            'background:linear-gradient(180deg,#152538 0%,#0c1724 100%);' +
            'border:1px solid rgba(240,185,73,0.55);box-shadow:0 16px 42px rgba(0,0,0,0.65);' +
            'color:#f1f6fb;padding:14px 16px;box-sizing:border-box;';
        panel.addEventListener('click', function (ev) {
            if (ev && ev.stopPropagation) { ev.stopPropagation(); }
        });

        var header = doc.createElement('div');
        header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;';
        var titleWrap = doc.createElement('div');
        var title = doc.createElement('div');
        title.textContent = '好友匹配赛 · 斯诺克模式';
        title.style.cssText = 'font:700 16px/1.2 sans-serif;color:#ffd573;';
        var subtitle = doc.createElement('div');
        subtitle.textContent = '专服连接: ' + SERVER_HOST + ':' + SERVER_PORT + '（仅本模式对局使用）';
        subtitle.style.cssText = 'font:11px/1.3 sans-serif;color:#8ba5be;margin-top:2px;';
        titleWrap.appendChild(title);
        titleWrap.appendChild(subtitle);
        header.appendChild(titleWrap);

        var closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = 'border:1px solid rgba(255,255,255,0.22);border-radius:8px;padding:5px 12px;' +
            'background:rgba(255,255,255,0.08);color:#e6eff8;font:600 12px/1.2 sans-serif;cursor:pointer;';
        closeBtn.addEventListener('click', function () { closeModal(false); });
        header.appendChild(closeBtn);
        panel.appendChild(header);

        var statusEl = doc.createElement('div');
        statusEl.style.cssText = 'font:12px/1.4 sans-serif;color:#ffd573;margin-bottom:10px;min-height:17px;';
        statusEl.textContent = pre.connected && pre.loggedIn
            ? formatPreConnectedStatus()
            : ('正在连接斯诺克专服 ' + SERVER_HOST + ' ...');
        panel.appendChild(statusEl);
        state.statusEl = statusEl;

        var grid = doc.createElement('div');
        grid.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;';

        // Left column: Create Room & Quick Match
        var left = doc.createElement('div');
        left.style.cssText = 'flex:1 1 220px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,0.04);' +
            'border:1px solid rgba(255,255,255,0.09);box-sizing:border-box;';
        var leftTitle = doc.createElement('div');
        leftTitle.textContent = '创建房间';
        leftTitle.style.cssText = 'font:700 13px/1.2 sans-serif;color:#fff;margin-bottom:8px;';
        left.appendChild(leftTitle);

        var fuzhuRow = doc.createElement('label');
        fuzhuRow.style.cssText = 'display:flex;align-items:center;gap:8px;font:12px/1.4 sans-serif;color:#dbe7f3;margin-bottom:8px;cursor:pointer;';
        var fuzhuChk = doc.createElement('input');
        fuzhuChk.type = 'checkbox';
        fuzhuChk.checked = true;
        state.fuzhuChk = fuzhuChk;
        fuzhuRow.appendChild(fuzhuChk);
        var fuzhuTxt = doc.createElement('span');
        fuzhuTxt.textContent = '开启原版瞄准辅助线';
        fuzhuRow.appendChild(fuzhuTxt);
        left.appendChild(fuzhuRow);

        var timeRow = doc.createElement('div');
        timeRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font:12px/1.4 sans-serif;color:#dbe7f3;';
        var timeLbl = doc.createElement('span');
        timeLbl.textContent = '出杆限时';
        var turnSel = doc.createElement('select');
        turnSel.style.cssText = 'border-radius:6px;padding:4px 8px;background:#0d1a28;color:#fff;border:1px solid rgba(255,255,255,0.2);font:12px sans-serif;';
        var times = [30, 45, 60];
        for (var ti = 0; ti < times.length; ti++) {
            var opt = doc.createElement('option');
            opt.value = String(times[ti]);
            opt.textContent = times[ti] + ' 秒';
            if (times[ti] === 45) { opt.selected = true; }
            turnSel.appendChild(opt);
        }
        state.turnSel = turnSel;
        timeRow.appendChild(timeLbl);
        timeRow.appendChild(turnSel);
        left.appendChild(timeRow);

        var createBtn = doc.createElement('button');
        createBtn.type = 'button';
        createBtn.textContent = '创建斯诺克房间';
        createBtn.style.cssText = 'width:100%;border:none;border-radius:8px;padding:9px 10px;margin-bottom:8px;cursor:pointer;' +
            'background:linear-gradient(180deg,#f6c85f 0%,#d99a26 100%);color:#1b1203;font:700 13px/1.2 sans-serif;';
        createBtn.addEventListener('click', function () {
            sendBattleRequest({
                action: 'create',
                isFuzhu: !!(state.fuzhuChk && state.fuzhuChk.checked),
                turnTime: state.turnSel ? safeInt(state.turnSel.value, 45) : 45
            });
        });
        left.appendChild(createBtn);

        var quickBtn = doc.createElement('button');
        quickBtn.type = 'button';
        quickBtn.textContent = '快速匹配好友局';
        quickBtn.style.cssText = 'width:100%;border:1px solid rgba(114,209,255,0.45);border-radius:8px;padding:8px 10px;cursor:pointer;' +
            'background:rgba(41,128,185,0.25);color:#bfe8ff;font:600 12px/1.2 sans-serif;';
        quickBtn.addEventListener('click', function () {
            sendBattleRequest({
                action: 'quick',
                isFuzhu: !!(state.fuzhuChk && state.fuzhuChk.checked),
                turnTime: state.turnSel ? safeInt(state.turnSel.value, 45) : 45
            });
        });
        left.appendChild(quickBtn);
        grid.appendChild(left);

        // Right column: Join by Room ID + Waiting Room List
        var right = doc.createElement('div');
        right.style.cssText = 'flex:1 1 240px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,0.04);' +
            'border:1px solid rgba(255,255,255,0.09);box-sizing:border-box;';
        var rightTitle = doc.createElement('div');
        rightTitle.textContent = '加入房间';
        rightTitle.style.cssText = 'font:700 13px/1.2 sans-serif;color:#fff;margin-bottom:8px;';
        right.appendChild(rightTitle);

        var joinRow = doc.createElement('div');
        joinRow.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';
        var roomInput = doc.createElement('input');
        roomInput.type = 'tel';
        roomInput.maxLength = 5;
        roomInput.placeholder = '输入4位房号';
        roomInput.style.cssText = 'flex:1;min-width:0;border-radius:8px;padding:7px 10px;border:1px solid rgba(255,255,255,0.22);' +
            'background:#0b1622;color:#fff;font:600 14px/1.2 sans-serif;letter-spacing:2px;';
        state.roomInput = roomInput;
        joinRow.appendChild(roomInput);

        var joinBtn = doc.createElement('button');
        joinBtn.type = 'button';
        joinBtn.textContent = '加入';
        joinBtn.style.cssText = 'flex-shrink:0;border:none;border-radius:8px;padding:7px 14px;cursor:pointer;' +
            'background:#2ecc71;color:#082112;font:700 13px/1.2 sans-serif;';
        joinBtn.addEventListener('click', function () {
            var num = safeInt(roomInput.value.replace(/[^\d]/g, ''), 0);
            if (!num) {
                setStatus('请输入有效的数字房号', true);
                return;
            }
            sendBattleRequest({ action: 'join', roomId: num });
        });
        joinRow.appendChild(joinBtn);
        right.appendChild(joinRow);

        var listHead = doc.createElement('div');
        listHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
        var listTitle = doc.createElement('span');
        listTitle.textContent = '等待中的房间';
        listTitle.style.cssText = 'font:600 12px/1.2 sans-serif;color:#b8cbe0;';
        var refreshBtn = doc.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.textContent = '刷新列表';
        refreshBtn.style.cssText = 'border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:3px 8px;cursor:pointer;' +
            'background:rgba(255,255,255,0.06);color:#d7e5f3;font:11px/1.2 sans-serif;';
        refreshBtn.addEventListener('click', function () {
            requestRoomList();
        });
        listHead.appendChild(listTitle);
        listHead.appendChild(refreshBtn);
        right.appendChild(listHead);

        var listEl = doc.createElement('div');
        listEl.style.cssText = 'max-height:110px;overflow-y:auto;';
        state.listEl = listEl;
        renderRoomList(pre.rooms);
        right.appendChild(listEl);

        grid.appendChild(right);
        panel.appendChild(grid);
        backdrop.appendChild(panel);
        backdrop.addEventListener('click', function () { closeModal(false); });
        doc.body.appendChild(backdrop);
        state.modal = backdrop;

        // Immediately refresh room list via pre-connected lobby WS (instant!)
        requestRoomList();
    }

    function hookLoginAutoConnect() {
        var lmCtor = root.LoginModel;
        if (lmCtor && lmCtor.prototype && !lmCtor.prototype.__poolGuideSnkPatched) {
            lmCtor.prototype.__poolGuideSnkPatched = true;
            var origOnLogin = lmCtor.prototype.onsocketlogin;
            if (typeof origOnLogin === 'function') {
                lmCtor.prototype.onsocketlogin = function () {
                    var res = origOnLogin.apply(this, arguments);
                    if (getLoggedInUserId() > 0) {
                        ensurePreConnect();
                    }
                    return res;
                };
            }
            var origEnterGame = lmCtor.prototype.enterGame;
            if (typeof origEnterGame === 'function') {
                lmCtor.prototype.enterGame = function () {
                    var res = origEnterGame.apply(this, arguments);
                    if (getLoggedInUserId() > 0) {
                        ensurePreConnect();
                    }
                    return res;
                };
            }
        }

        var idxCtor = root.IndexView;
        if (idxCtor && idxCtor.prototype && !idxCtor.prototype.__poolGuideSnkPatched) {
            idxCtor.prototype.__poolGuideSnkPatched = true;
            var origIdxShow = idxCtor.prototype.show;
            if (typeof origIdxShow === 'function') {
                idxCtor.prototype.show = function () {
                    var res = origIdxShow.apply(this, arguments);
                    if (getLoggedInUserId() > 0) {
                        ensurePreConnect();
                    }
                    return res;
                };
            }
        }

        // If the user is already logged in when attach() executes, connect immediately
        if (getLoggedInUserId() > 0) {
            ensurePreConnect();
        }
    }

    function hookCreateRoomTipsView() {
        var ctor = root.CreateRoomTipsView;
        if (!ctor || !ctor.prototype || ctor.prototype.__poolGuideSnkPatched) { return; }
        ctor.prototype.__poolGuideSnkPatched = true;

        var origShow = ctor.prototype.show;
        if (typeof origShow === 'function') {
            ctor.prototype.show = function () {
                var res = origShow.apply(this, arguments);
                try {
                    if (this.createRoomBtn1) {
                        this.createRoomBtn1.alpha = 1;
                        this.createRoomBtn1.enabled = true;
                        this.createRoomBtn1.touchEnabled = true;
                    }
                    if (this.lockGroup) { this.lockGroup.visible = false; }
                    if (this.lockImg0) { this.lockImg0.visible = false; }
                } catch (ignored) {}
                if (getLoggedInUserId() > 0) {
                    ensurePreConnect();
                }
                return res;
            };
        }

        var origOnTouch = ctor.prototype.onTouch;
        if (typeof origOnTouch === 'function') {
            ctor.prototype.onTouch = function (target) {
                if (target && target === this.createRoomBtn1) {
                    openLobbyModal(this);
                    return;
                }
                return origOnTouch.apply(this, arguments);
            };
        }

        var origDispose = ctor.prototype.dispose;
        if (typeof origDispose === 'function') {
            ctor.prototype.dispose = function () {
                if (state.tipsView === this) {
                    closeModal(state.inRoom);
                }
                return origDispose.apply(this, arguments);
            };
        }
    }

    function hookSnkOneVOneView() {
        var ctor = root.SnkOneVOneView;
        if (!ctor || !ctor.prototype || ctor.prototype.__poolGuideSnkPatched) { return; }
        ctor.prototype.__poolGuideSnkPatched = true;

        var origOnPlayerList = ctor.prototype.onPlayerList;
        if (typeof origOnPlayerList === 'function') {
            ctor.prototype.onPlayerList = function () {
                var res = origOnPlayerList.apply(this, arguments);
                if (state.active && state.roomId && !this._isGameStart) {
                    var count = 0;
                    if (this._chairUsers) {
                        if (this._chairUsers[1]) { count++; }
                        if (this._chairUsers[2]) { count++; }
                    }
                    showRoomBadge(state.roomId, count >= 2 ? '好友已加入 · 请双方点击准备' : '等待好友加入');
                }
                return res;
            };
        }

        var origOnGameStart = ctor.prototype.onGameStart;
        if (typeof origOnGameStart === 'function') {
            ctor.prototype.onGameStart = function () {
                if (state.active) {
                    hideBadge();
                }
                return origOnGameStart.apply(this, arguments);
            };
        }

        var origDispose = ctor.prototype.dispose;
        if (typeof origDispose === 'function') {
            ctor.prototype.dispose = function () {
                var res = origDispose.apply(this, arguments);
                if (state.active) {
                    disconnectBattleServer();
                }
                return res;
            };
        }
    }

    function hookPrivateResultView() {
        var ctor = root.PrivateResultView;
        if (!ctor || !ctor.prototype || ctor.prototype.__poolGuideSnkPatched) { return; }
        ctor.prototype.__poolGuideSnkPatched = true;

        var origSetSnk = ctor.prototype.setSnookerInfo;
        if (typeof origSetSnk === 'function') {
            ctor.prototype.setSnookerInfo = function () {
                var res = origSetSnk.apply(this, arguments);
                if (state.lastRoomId && root.BaseDef && root.GameType && root.BaseDef.gameType === root.GameType.SNK_CLUB) {
                    try {
                        if (this.l_roomName) { this.l_roomName.text = '好友斯诺克'; }
                        if (this.l_roomId) { this.l_roomId.text = '房号:' + state.lastRoomId; }
                    } catch (ignored) {}
                }
                return res;
            };
        }
    }

    function hookGameModelIsolation() {
        var gmCtor = root.GameModel;
        if (gmCtor && gmCtor.prototype && !gmCtor.prototype.__poolGuideSnkPatched) {
            gmCtor.prototype.__poolGuideSnkPatched = true;
            var origBattleUrl = gmCtor.prototype.onSceneBattleUrl;
            if (typeof origBattleUrl === 'function') {
                gmCtor.prototype.onSceneBattleUrl = function () {
                    if (state.active || state.modal) {
                        closeModal(false);
                        disconnectBattleServer();
                    }
                    return origBattleUrl.apply(this, arguments);
                };
            }
            var origOnLogin = gmCtor.prototype.onLogin;
            if (typeof origOnLogin === 'function') {
                gmCtor.prototype.onLogin = function () {
                    var res = origOnLogin.apply(this, arguments);
                    if (state.active && state.pendingDispatch && this._isLoginSuccess) {
                        onFightLoginEvent();
                    }
                    return res;
                };
            }
        }
    }

    function attachFightSocketListeners() {
        if (root.FightInPackageType) {
            root.FightInPackageType[EVT_RESP] = OP_S2C_RESP;
        }
        if (root.FightSocketEvent) {
            root.FightSocketEvent[EVT_RESP] = EVT_RESP;
            root.FightSocketEvent[OP_S2C_RESP] = EVT_RESP;
        }
        var fsm = root.FightSocketManager && root.FightSocketManager.instance;
        if (!fsm || fsm.__poolGuideSnkListening) { return; }
        fsm.__poolGuideSnkListening = true;

        fsm.addEventListener(EVT_RESP, onServerResp, null);
        if (root.FightSocketEvent && root.FightSocketEvent.MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME) {
            fsm.addEventListener(root.FightSocketEvent.MSG_S2C_SNOOKER_CLUB_1V1_ROOM_END_GAME, onFightSnkEndGame, null);
        }
        if (root.SocketEvents) {
            if (root.SocketEvents.SOCKET_ERROR) {
                fsm.addEventListener(root.SocketEvents.SOCKET_ERROR, onFightSocketErrorOrClose, null);
            }
            if (root.SocketEvents.SOCKET_CLOSE) {
                fsm.addEventListener(root.SocketEvents.SOCKET_CLOSE, onFightSocketErrorOrClose, null);
            }
        }
    }

    function attach() {
        if (state.attached) { return; }
        state.attached = true;
        hookLoginAutoConnect();
        hookCreateRoomTipsView();
        hookSnkOneVOneView();
        hookPrivateResultView();
        hookGameModelIsolation();
        attachFightSocketListeners();
    }

    root.__poolGuideSnookerFriend = {
        SERVER_HOST: SERVER_HOST,
        SERVER_PORT: SERVER_PORT,
        OP_C2S_REQ: OP_C2S_REQ,
        OP_S2C_RESP: OP_S2C_RESP,
        attach: attach,
        ensurePreConnect: ensurePreConnect,
        closePreConnect: closePreConnect,
        openLobbyModal: openLobbyModal,
        closeModal: closeModal,
        sendChatText: sendChatText,
        setChatOpen: setChatOpen,
        disconnect: disconnectBattleServer,
        getState: function () {
            return {
                attached: state.attached,
                active: state.active,
                inRoom: state.inRoom,
                roomId: state.roomId,
                chairId: state.chairId,
                chatOpen: state.chatOpen,
                chatUnread: state.chatUnread,
                chatCount: state.chatMessages.length,
                preConnected: pre.connected,
                preLoggedIn: pre.loggedIn,
                rttMs: pre.rttMs,
                onlineUsers: pre.onlineUsers,
                serverHost: SERVER_HOST,
                serverPort: SERVER_PORT
            };
        }
    };
}(window));
