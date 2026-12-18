"""Back up and extend the game's downloaded JS. Python standard library only."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import queue
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import uuid
from urllib.parse import urlsplit
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKAGE = "com.krmtqds.aligames"
GAME_ROOT = f"/data/user/0/{PACKAGE}/files/swgn8ball"
GAME_JS = GAME_ROOT + "/js/main.min.js"
GAME_ENTRY = GAME_ROOT + "/index.html"
START = b"\n<!--__POOL_GUIDE_EXTENDER_START_v1__-->\n"
END = b"\n<!--__POOL_GUIDE_EXTENDER_END_v1__-->\n"
CONFIG = b"<!-- POOL_GUIDE_CONFIG="


class ToolError(RuntimeError):
    pass


def digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def split_patch(content: bytes) -> tuple[bytes, dict | None]:
    if START not in content:
        return content, None
    if content.count(START) != 1 or content.count(END) != 1:
        raise ToolError("已有补丁的边界异常；为保护文件，停止修改。")
    prefix, tail = content.split(START, 1)
    payload, suffix = tail.split(END, 1)
    base = prefix + suffix
    line = payload.split(b"\n", 1)[0]
    if not line.startswith(CONFIG) or not line.endswith(b" -->"):
        raise ToolError("补丁配置损坏。")
    config = json.loads(line[len(CONFIG):-4])
    if config.get("base_sha256") != digest(base):
        raise ToolError("原脚本在打补丁后被其他程序修改，停止覆盖。")
    return base, config


def validate_settings(settings: dict) -> dict:
    mode = settings.get("mode", "fixed")
    length = float(settings.get("length", 220))
    factor = float(settings.get("factor", 6))
    if mode not in ("fixed", "multiply") or not math.isfinite(length) or not 10 <= length <= 1500 or not math.isfinite(factor) or not 1 <= factor <= 30:
        raise ToolError("固定长度需为 10–1500，倍数需为 1–30。")
    auto_style = settings.get("autoEightStyle", "steady")
    if auto_style not in ("steady", "aggressive"):
        raise ToolError("自动打球风格无效。")
    auto_shot_speed = settings.get("autoShotSpeed", "slow")
    if auto_shot_speed not in ("slow", "medium", "fast"):
        raise ToolError("自动打球速度档位无效。")
    result = {"mode": mode, "length": length, "factor": factor, "showSplit": bool(settings.get("showSplit", True)),
            "bankPrediction": bool(settings.get("bankPrediction", False)),
            "originalGuide": bool(settings.get("originalGuide", False)),
            "firstHitPocket": bool(settings.get("firstHitPocket", False)),
            "snookerAllReds": bool(settings.get("snookerAllReds", False)),
            "eightBallAllButBlack": bool(settings.get("eightBallAllButBlack", False)),
            "autoBreak": bool(settings.get("autoBreak", False)),
            "autoNineBreak9": bool(settings.get("autoNineBreak9", False)),
            "autoLagLeftRail": bool(settings.get("autoLagLeftRail", False)),
            "autoEightBall": bool(settings.get("autoEightBall", False)),
            "autoEightStyle": auto_style,
            "autoShotSpeed": auto_shot_speed,
            "autoRankMatch": bool(settings.get("autoRankMatch", False)),
            "autoWuJin": bool(settings.get("autoWuJin", False)),
            "autoWuJinLoop": bool(settings.get("autoWuJinLoop", False)),
            "autoSnooker": bool(settings.get("autoSnooker", False)),
            "autoLuckBall": bool(settings.get("autoLuckBall", False))}
    if "bankCount" in settings:
        count = settings["bankCount"]
        if isinstance(count, bool) or not isinstance(count, (int, float)) or not 1 <= count <= 6 or int(count) != count:
            raise ToolError("反弹次数需为 1–6 的整数。")
        result["bankCount"] = int(count)
    remote = settings.get("remote")
    if remote is not None:
        if not isinstance(remote, dict):
            raise ToolError("电脑计算连接设置无效。")
        parsed = urlsplit(str(remote.get("url", "")))
        token = str(remote.get("token", ""))
        try:
            port = parsed.port
        except ValueError as error:
            raise ToolError("电脑计算端口无效。") from error
        if parsed.scheme != "ws" or not parsed.hostname or not port or parsed.path not in ("", "/") or parsed.query or parsed.fragment or parsed.username or parsed.password or not re.fullmatch(r"[a-f0-9]{32,64}", token):
            raise ToolError("电脑地址需为 ws://IP:端口，且包含有效的连接密钥。")
        result["remote"] = {"url": remote["url"].rstrip("/"), "token": token, "maxAgeMs": 120}
    return result


def build_patch(content: bytes, settings: dict) -> bytes:
    base, _ = split_patch(content)
    position = base.lower().rfind(b"</body>")
    if position < 0 or b"<html" not in base.lower() or b"manifest.json" not in base:
        raise ToolError("游戏入口页面结构与已分析版本不匹配，未作修改。")
    config = {"base_sha256": digest(base), "settings": validate_settings(settings)}
    request = json.dumps({"action": "apply", "settings": config["settings"]}, separators=(",", ":"))
    hook = (ROOT / "guide.js").read_text(encoding="utf-8").rstrip().rstrip(";")
    remote = config["settings"].get("remote")
    names = ("shot_inputs.js", "remote_physics.js", "break_solver.js", "eight_ball_auto.js", "wujin_auto.js", "snooker_auto.js", "luck_ball_auto.js", "live_controls.js") if remote else ("shot_inputs.js", "bank_physics.js", "break_solver.js", "eight_ball_auto.js", "wujin_auto.js", "snooker_auto.js", "luck_ball_auto.js", "live_controls.js")
    modules = "\n".join((ROOT / name).read_text(encoding="utf-8") for name in names)
    if remote:
        modules = "window.__poolGuideRemoteConfig=" + json.dumps(remote, separators=(",", ":")) + ";\n" + modules
    hook = "(function(){\n" + modules + "\nreturn (" + hook + ");}())"
    payload = "(function(){var attempts=0;function install(){if(typeof window.VisualGuide!=='function'){if(++attempts<2400){setTimeout(install,250);}return;}try{window.__poolGuideRequest=" + request + ";var result=(" + hook + ");window.__poolGuideLoadResult=result;if(result.ok&&result.installed){var badge=document.createElement('div');badge.id='poolguide-status';badge.textContent=result.settings.originalGuide?'原版辅助线':(result.settings.bankPrediction?'反弹预测 · 最多'+(result.settings.bankCount||3)+'次':'辅助线 '+(result.settings.mode==='fixed'?result.settings.length:result.settings.factor+'x'));if(result.settings.firstHitPocket&&result.firstHitPocketReady){badge.textContent+=' · 首碰必进';}badge.style.cssText='position:fixed;right:8px;bottom:5px;z-index:2147483647;pointer-events:none;color:#79fff0;background:rgba(0,0,0,.5);padding:3px 7px;border-radius:4px;font:12px sans-serif;';document.body.appendChild(badge);}if(result.ok&&result.installed&&window.__poolGuideControls){window.__poolGuideControls.mount(window.__poolGuideExtender);}console.info('POOL_GUIDE_EXTENDER '+JSON.stringify(result));}catch(e){window.__poolGuideLoadResult={ok:false,reason:String(e)};console.error('POOL_GUIDE_EXTENDER '+e);}finally{delete window.__poolGuideRequest;}}install();}());"
    metadata = json.dumps(config, separators=(",", ":")).encode("utf-8")
    addition = START + CONFIG + metadata + b" -->\n<script>\n" + payload.encode("utf-8") + b"\n</script>" + END
    return base[:position] + addition + base[position:]


def run(args: list[str], timeout: int = 30, check: bool = True) -> str:
    result = subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if check and result.returncode:
        raise ToolError((result.stderr.strip() or result.stdout.strip())[-2000:])
    return result.stdout.strip()


class Connection:
    def __init__(self, serial: str | None = None, log=print):
        self.serial = serial
        self.log = log
        self.adb = shutil.which("adb")
        if not self.adb:
            raise ToolError("未找到 adb，请先安装 Android Platform Tools 并加入 PATH。")

    def command(self, *args: str, check=True) -> str:
        return run([self.adb, "-s", self.serial, *args], check=check)

    def root(self, command: str, check=True) -> str:
        return self.command("shell", "su -c " + shlex.quote(command), check=check)

    def connect(self):
        devices = re.findall(r"^([^\s]+)\s+device\s*$", run([self.adb, "devices"]), re.MULTILINE)
        if self.serial and self.serial not in devices:
            raise ToolError(f"设备 {self.serial} 未连接或未授权。")
        if not self.serial:
            if len(devices) != 1:
                raise ToolError("请连接一台已授权的手机；多台设备时使用 --serial。")
            self.serial = devices[0]
        if "uid=0(" not in self.root("id"):
            raise ToolError("此工具需要手机 Root，并给 ADB Shell 授予 su 权限。")

    def remote_hash(self, path: str) -> str:
        output = self.root("sha256sum " + path)
        value = output.split()[0] if output else ""
        if not re.fullmatch(r"[0-9a-f]{64}", value):
            raise ToolError("无法校验手机文件。")
        return value

    def read(self, remote: str) -> bytes:
        temporary = "/data/local/tmp/poolguide-read-" + uuid.uuid4().hex + ".js"
        with tempfile.TemporaryDirectory(prefix="poolguide-") as folder:
            local = Path(folder) / "source.js"
            try:
                self.root(f"cp {remote} {temporary}; chmod 644 {temporary}")
                self.command("pull", temporary, str(local))
                content = local.read_bytes()
                if digest(content) != self.remote_hash(remote):
                    raise ToolError("读取期间游戏脚本发生变化，请重试。")
                return content
            finally:
                self.root("rm -f " + temporary, check=False)

    def launch(self):
        resolved = self.command("shell", "cmd", "package", "resolve-activity", "--brief", PACKAGE)
        components = re.findall(r"^" + re.escape(PACKAGE) + r"/[^\s]+$", resolved, re.MULTILINE)
        if len(components) != 1:
            raise ToolError("找不到游戏启动入口，请手动启动游戏。")
        self.command("shell", "am", "start", "-W", "-n", components[0])

    def execute(self, action: str, settings: dict | None = None) -> dict:
        self.connect()
        self.log("读取手机热更新脚本并校验…")
        current = self.read(GAME_ENTRY)
        base, config = split_patch(current)
        base_sha = digest(base)
        backup = GAME_ENTRY + ".poolguide-original-" + base_sha
        result = {"serial": self.serial, "installed": config is not None, "sha256": digest(current), "base_sha256": base_sha, "settings": config["settings"] if config else None, "path": GAME_ENTRY}
        if action == "status":
            return result
        if action not in ("apply", "restore"):
            raise ToolError("未知操作。")
        if action == "restore" and config is None:
            return result
        if action == "apply":
            logic = self.read(GAME_JS).decode("utf-8")
            required = ["var VisualGuide=", "calculateGuideLength", "calculateGuideLength2", "drawGuideLessSharpAngle", "isOpenFuZhu"]
            if (settings or {}).get("bankPrediction", False):
                required += ["findFirstCollisionBall", "ballLineCollision", "ballBallCollision", "BallLineCollision", "m_cTableShape"]
            if any((settings or {}).get(name, False) for name in ("firstHitPocket", "snookerAllReds", "eightBallAllButBlack")):
                required += ["var Table=", "handleCollision", "shotPlayerLocalIndex", "BallPocketCollision",
                             "BALL_ENTERED_POCKET", "BALL_POCKETED", "ballPocketed", "nSTATE_IN_BALL_RUNNER"]
            if (settings or {}).get("snookerAllReds", False):
                required += ["BallPropertiesSnk", "BALL_CLASSIFICATION_REDBALL"]
            if any(key not in logic for key in required):
                raise ToolError("当前主脚本的辅助线结构与已分析版本不匹配，未作修改。")
        replacement = build_patch(current, settings or {}) if action == "apply" else base
        # Preserve a local, content-addressed backup before any phone-side write.
        backup_dir = ROOT / ".backups" / re.sub(r"[^A-Za-z0-9_.-]", "_", self.serial)
        backup_dir.mkdir(parents=True, exist_ok=True)
        local_backup = backup_dir / (base_sha + ".html")
        if local_backup.exists() and digest(local_backup.read_bytes()) != base_sha:
            raise ToolError("本地原脚本备份校验失败。")
        local_backup.write_bytes(base)
        if config is None:
            # cp -n retains a previous backup; its digest must still match.
            self.root(f"cp -pn {GAME_ENTRY} {backup}")
        if self.remote_hash(backup) != base_sha:
            raise ToolError("手机端原脚本备份校验失败，未写入补丁。")
        token = uuid.uuid4().hex
        upload = f"/data/local/tmp/poolguide-write-{token}.js"
        rollback = f"/data/local/tmp/poolguide-rollback-{token}.js"
        with tempfile.TemporaryDirectory(prefix="poolguide-") as folder:
            local = Path(folder) / "index.html"
            node = shutil.which("node")
            if node and action == "apply":
                script = replacement.split(START, 1)[1].split(b"<script>\n", 1)[1].split(b"\n</script>", 1)[0]
                check_file = Path(folder) / "check.js"
                check_file.write_bytes(script)
                run([node, "--check", str(check_file)])
            local.write_bytes(replacement)
            self.log("备份完成，准备应用并重启游戏…")
            self.command("push", str(local), upload)
            local.write_bytes(current)
            self.command("push", str(local), rollback)
            stopped = False
            wrote = False
            try:
                if self.remote_hash(GAME_ENTRY) != digest(current):
                    raise ToolError("写入前检测到游戏更新，请重新连接。")
                self.command("shell", "am", "force-stop", PACKAGE)
                stopped = True
                if self.remote_hash(GAME_ENTRY) != digest(current):
                    raise ToolError("停止游戏时脚本发生变化，未覆盖文件，请重试。")
                wrote = True
                # Writing the existing inode keeps its UID, permissions and SELinux label.
                self.root(f"cat {upload} > {GAME_ENTRY}")
                if self.remote_hash(GAME_ENTRY) != digest(replacement):
                    raise ToolError("写入后的哈希不符。")
                self.launch()
            except Exception:
                if wrote:
                    self.root(f"cat {rollback} > {GAME_ENTRY}")
                    if self.remote_hash(GAME_ENTRY) != digest(current):
                        raise ToolError("自动回滚未通过校验；原脚本备份位于：" + backup)
                if stopped:
                    self.launch()
                raise
            finally:
                self.root(f"rm -f {upload} {rollback}", check=False)
        result.update(installed=action == "apply", sha256=digest(replacement), settings=validate_settings(settings or {}) if action == "apply" else None, backup=str(local_backup), remote_backup=backup, restarted=True)
        return result


def gui(serial: str | None):
    import tkinter as tk
    from tkinter import ttk

    root = tk.Tk()
    root.title("超级台球大师 · 辅助线加长")
    root.geometry("640x740")
    root.minsize(600, 710)
    events = queue.Queue()
    backend = Connection(serial, lambda value: events.put(("log", value)))
    frame = ttk.Frame(root, padding=22)
    frame.pack(fill="both", expand=True)
    ttk.Label(frame, text="辅助线加长", font=("Microsoft YaHei UI", 19, "bold")).pack(anchor="w")
    ttk.Label(frame, text="ADB + Root · 自动备份原脚本 · 应用或恢复时会重启游戏").pack(anchor="w", pady=(6, 18))
    mode = tk.StringVar(value="固定长度")
    length = tk.StringVar(value="220")
    factor = tk.StringVar(value="6")
    split = tk.BooleanVar(value=True)
    banks = tk.BooleanVar(value=False)
    first_pocket = tk.BooleanVar(value=False)
    snooker_reds = tk.BooleanVar(value=False)
    eight_sweep = tk.BooleanVar(value=False)
    grid = ttk.Frame(frame)
    grid.pack(fill="x")
    for row, label in enumerate(["加长方式", "固定长度（逻辑单位）", "加长倍数"]):
        ttk.Label(grid, text=label).grid(row=row, column=0, sticky="w", pady=6)
    ttk.Combobox(grid, textvariable=mode, values=["固定长度", "按倍数加长"], state="readonly", width=20).grid(row=0, column=1, padx=12)
    ttk.Spinbox(grid, from_=10, to=1500, increment=10, textvariable=length, width=22).grid(row=1, column=1, padx=12)
    ttk.Spinbox(grid, from_=1, to=30, textvariable=factor, width=22).grid(row=2, column=1, padx=12)
    ttk.Checkbutton(frame, text="同时显示碰撞后的分裂线", variable=split).pack(anchor="w", pady=12)
    ttk.Checkbutton(frame, text="启动时开启反弹预测", variable=banks).pack(anchor="w")
    ttk.Label(frame, text="反弹预测开启后按撞库次数绘制，遇后续碰球或袋口停止。\n青色为母球，黄色为目标球；目标球轨迹需启用分裂线。", wraplength=590).pack(anchor="w", pady=(8, 0))
    ttk.Checkbutton(frame, text="首次碰撞目标球必进洞", variable=first_pocket).pack(anchor="w", pady=(12, 0))
    ttk.Checkbutton(frame, text="斯诺克碰红球后全部红球入袋", variable=snooker_reds).pack(anchor="w", pady=(8, 0))
    ttk.Checkbutton(frame, text="中八碰球后非黑八目标球全部入袋", variable=eight_sweep).pack(anchor="w", pady=(8, 0))
    ttk.Label(frame, text="这里配置启动状态；应用后可在游戏内“入袋开关”动态切换。开启从下一杆生效，关闭阻止后续触发，模式专用开关优先。", wraplength=590).pack(anchor="w", pady=(6, 0))
    actions = ttk.Frame(frame)
    actions.pack(fill="x", pady=16)
    status = tk.StringVar(value="尚未连接。关闭面板会保留设置，可随时再次打开并恢复。")
    ttk.Label(frame, textvariable=status, wraplength=585, foreground="#245a79").pack(anchor="w", pady=6)
    busy = False
    buttons = []

    def submit(action):
        nonlocal busy
        if busy:
            return
        try:
            config = validate_settings({"mode": "fixed" if mode.get() == "固定长度" else "multiply", "length": float(length.get()), "factor": float(factor.get()), "showSplit": split.get(), "bankPrediction": banks.get(), "firstHitPocket": first_pocket.get(), "snookerAllReds": snooker_reds.get(), "eightBallAllButBlack": eight_sweep.get()})
        except (ValueError, ToolError) as error:
            status.set(str(error))
            return
        busy = True
        for button in buttons:
            button.configure(state="disabled")
        status.set("正在连接手机…")

        def work():
            try:
                events.put(("done", (action, backend.execute(action, config))))
            except Exception as error:
                events.put(("error", str(error)))
        threading.Thread(target=work, daemon=True).start()

    for label, action in [("连接 / 读取状态", "status"), ("应用并重启游戏", "apply"), ("恢复并重启游戏", "restore")]:
        button = ttk.Button(actions, text=label, command=lambda a=action: submit(a))
        button.pack(side="left", padx=(0, 8))
        buttons.append(button)

    def drain():
        nonlocal busy
        while True:
            try:
                kind, value = events.get_nowait()
            except queue.Empty:
                break
            if kind == "log":
                status.set(value)
                continue
            busy = False
            for button in buttons:
                button.configure(state="normal")
            if kind == "error":
                status.set("操作失败：" + value)
                continue
            action, result = value
            if result["installed"]:
                current = result["settings"]
                mode.set("固定长度" if current["mode"] == "fixed" else "按倍数加长")
                length.set(str(current["length"]))
                factor.set(str(current["factor"]))
                split.set(current["showSplit"])
                banks.set(current.get("bankPrediction", False))
                first_pocket.set(current.get("firstHitPocket", False))
                snooker_reds.set(current.get("snookerAllReds", False))
                eight_sweep.set(current.get("eightBallAllButBlack", False))
                status.set("已写入设置并重启游戏。" if action == "apply" else "手机已连接，已读取当前补丁设置。")
            else:
                status.set("已恢复原脚本并重启游戏。" if action == "restore" and result.get("restarted") else "手机已连接，当前为原始线长。")
        root.after(100, drain)

    def close():
        if busy:
            status.set("正在完成写入或备份，请等待操作完成后关闭。")
        else:
            root.destroy()

    root.protocol("WM_DELETE_WINDOW", close)
    root.after(100, drain)
    root.mainloop()


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="超级台球大师辅助线加长（ADB + Root，自动备份）")
    parser.add_argument("action", nargs="?", choices=["gui", "status", "apply", "restore"], default="gui")
    parser.add_argument("--serial")
    parser.add_argument("--mode", choices=["fixed", "multiply"], default="fixed")
    parser.add_argument("--length", type=float, default=220)
    parser.add_argument("--factor", type=float, default=6)
    parser.add_argument("--keep-split-setting", action="store_true")
    parser.add_argument("--bank-prediction", action="store_true", help="启用反弹预测，游戏内可实时设置 1–6 次")
    parser.add_argument("--original-guide", action="store_true", help="开启原版辅助线（暂停反弹预测与线长加长，使用游戏原生辅助线）")
    parser.add_argument("--first-hit-pocket", action="store_true", help="自己的母球每杆首次碰撞的目标球直接入袋")
    parser.add_argument("--snooker-all-reds", action="store_true", help="斯诺克碰红球后全部红球入袋")
    parser.add_argument("--eight-ball-all-but-black", action="store_true", help="中八碰球后非黑八目标球全部入袋")
    parser.add_argument("--auto-eight-ball", action="store_true", help="开启全自动打中八（纯物理+报袋）")
    parser.add_argument("--auto-nine-break9", action="store_true", help="开启自动9球开球进9号（纯物理黄金9）")
    parser.add_argument("--auto-luck-ball", action="store_true", help="开启全自动打幸运球（纯物理冲最高环）")
    parser.add_argument("--auto-rank-match", action="store_true", help="开启自动开局排位（结束排位对局后自动开始下一局）")
    args = parser.parse_args()
    if args.action == "gui":
        gui(args.serial)
    else:
        connection = Connection(args.serial, lambda text: print(text, file=sys.stderr, flush=True))
        result = connection.execute(args.action, {"mode": args.mode, "length": args.length, "factor": args.factor, "showSplit": not args.keep_split_setting, "bankPrediction": args.bank_prediction, "originalGuide": args.original_guide, "firstHitPocket": args.first_hit_pocket, "snookerAllReds": args.snooker_all_reds, "eightBallAllButBlack": args.eight_ball_all_but_black, "autoNineBreak9": args.auto_nine_break9, "autoEightBall": args.auto_eight_ball, "autoLuckBall": args.auto_luck_ball, "autoRankMatch": args.auto_rank_match})
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("错误：" + str(error), file=sys.stderr)
        sys.exit(1)
