r"""
谁是卧底联机服务器 — Cloudflare Tunnel 启动器
（参考 Vocabulary-APP 的 tunnel 方案）

流程：
1. 等待本地 FastAPI 就绪（/api/health，直连不走系统代理）
2. 启动 cloudflared.exe tunnel --url http://127.0.0.1:8000
3. 从输出解析 https://xxxx.trycloudflare.com 公网地址
4. 自动验证公网可达性（直连重试，防止拿到"死"地址）
5. 复制到系统剪贴板（clip 命令，URL 为纯 ASCII）
6. 写入 tunnel/tunnel_config.json 并打印
7. 持续运行（关闭本窗口 = 关闭隧道）

用法：
  python tunnel\start_tunnel.py           # 完整 cloudflared 日志
  python tunnel\start_tunnel.py --quiet   # 精简输出（一键脚本前台运行）

已知问题：VPN/Clash TUN 模式会掐断 cloudflared 与 Cloudflare 边缘的
TLS 握手（拿到域名但 530/1033 不可达）。cloudflared 会一直自动重试，
关闭 VPN 后无需重启即可自动恢复。

注意：免费快速隧道每次启动地址都会变化，需在 App 中更新服务器地址。
"""
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.request

BASE_DIR = pathlib.Path(__file__).resolve().parent          # server/tunnel/
SERVER_DIR = BASE_DIR.parent                                 # server/
CLOUDFLARED = BASE_DIR / "cloudflared.exe"
CONFIG_FILE = BASE_DIR / "tunnel_config.json"
LOG_FILE = BASE_DIR / "cloudflared.log"
LOCAL_URL = "http://127.0.0.1:8000"
URL_PATTERN = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")

# 直连 opener：不读系统代理（VPN/Clash 开启时 127.0.0.1 也会被代理拦截）
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def wait_server(timeout: float = 60.0) -> bool:
    """等待本地 FastAPI 就绪。"""
    print("[tunnel] waiting for local FastAPI ...", flush=True)
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with OPENER.open(f"{LOCAL_URL}/api/health", timeout=3) as r:
                if r.status == 200:
                    print("[tunnel] local server is up", flush=True)
                    return True
        except Exception:
            pass
        time.sleep(1.0)
    return False


def verify_public(url: str, timeout: float = 45.0) -> bool:
    """验证公网地址真实可达（防止拿到注册失败的"死"地址）。"""
    print("[tunnel] verifying public URL (may take up to 45s) ...", flush=True)
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with OPENER.open(f"{url}/api/health", timeout=5) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(3.0)
    return False


def copy_to_clipboard(text: str) -> bool:
    """公网地址复制到 Windows 剪贴板（clip 命令，纯 ASCII 无编码问题）。"""
    try:
        p = subprocess.Popen(["clip"], stdin=subprocess.PIPE)
        p.communicate(text.encode("utf-8"))
        return True
    except Exception:
        return False


def write_config(public_url: str) -> None:
    cfg = {
        "local_host": "127.0.0.1",
        "local_port": 8000,
        "public_base_url": public_url,
        "public_ws_url": f"{public_url}/ws",
        "tunnel_provider": "cloudflare",
        "updated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    CONFIG_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> int:
    quiet = "--quiet" in sys.argv

    if not CLOUDFLARED.exists():
        print("[tunnel] cloudflared.exe not found.", flush=True)
        print("[tunnel] run: server\\tunnel\\download_cloudflared.bat first,", flush=True)
        print("[tunnel] or download from:", flush=True)
        print("[tunnel] https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe", flush=True)
        try:
            input("[tunnel] press Enter to exit ...")
        except EOFError:
            pass
        return 1

    if not wait_server():
        print("[tunnel] local server not reachable, tunnel aborted", flush=True)
        try:
            input("[tunnel] press Enter to exit ...")
        except EOFError:
            pass
        return 1

    print("[tunnel] starting cloudflare quick tunnel ...", flush=True)
    if quiet:
        print("[tunnel] waiting for public URL (10~30s) ...", flush=True)

    logf = None
    if quiet:
        try:
            logf = open(LOG_FILE, "w", encoding="utf-8", errors="replace")
        except Exception:
            logf = None

    proc = subprocess.Popen(
        # --protocol http2：强制 TCP（QUIC/UDP 在国内运营商网络常被限速/阻断）
        [str(CLOUDFLARED), "tunnel", "--url", LOCAL_URL, "--no-autoupdate",
         "--protocol", "http2"],
        cwd=str(BASE_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    public_url = None
    verified = False
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if quiet:
                if logf:
                    logf.write(line)
                    logf.flush()
            else:
                print("  " + line.rstrip(), flush=True)
            if public_url is None:
                m = URL_PATTERN.search(line)
                if m:
                    public_url = m.group(0)
                    write_config(public_url)
                    copied = copy_to_clipboard(public_url)
                    verified = verify_public(public_url)
                    print(flush=True)
                    print("=" * 60, flush=True)
                    print(f"  PUBLIC URL : {public_url}", flush=True)
                    print(f"  HTTP API   : {public_url}/api/health", flush=True)
                    print(f"  WebSocket  : {public_url}/ws?token=<access_token>", flush=True)
                    print(f"  saved to   : {CONFIG_FILE}", flush=True)
                    print(flush=True)
                    if copied:
                        print("  [OK] URL copied to CLIPBOARD !", flush=True)
                        print("       Paste into App:  Profile -> Online Server", flush=True)
                    else:
                        print("  [WARN] clipboard copy failed, copy the URL above manually", flush=True)
                    print("=" * 60, flush=True)
                    print(flush=True)
                    if verified:
                        print("[tunnel] public URL verified: REACHABLE", flush=True)
                    else:
                        print("[tunnel] [WARN] public URL NOT reachable yet !", flush=True)
                        print("       Common cause: VPN / Clash TUN mode blocks the", flush=True)
                        print("       tunnel data channel. cloudflared keeps retrying:", flush=True)
                        print("       turn OFF the VPN and this window will recover", flush=True)
                        print("       automatically (no restart needed).", flush=True)
                    print(flush=True)
                    print("[tunnel] keep this window OPEN to keep the tunnel alive", flush=True)
        # stdout 结束（进程退出）
        print("[tunnel] cloudflared exited", flush=True)
    except KeyboardInterrupt:
        pass
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        if logf:
            try:
                logf.close()
            except Exception:
                pass
    return 0 if public_url else 1


if __name__ == "__main__":
    sys.exit(main())
