#!/usr/bin/env python3
"""Willow launcher. Run: python3 start.py  (or: python3 start.py warp | direct)"""
import hashlib
import io
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WINDOWS = os.name == "nt"
EXE = ".exe" if WINDOWS else ""
WARP_DIR = Path.home() / ".config" / "wgcf-warp"
WARP_PORT = 40000
PORT = os.environ.get("PORT", "8080")
PORT = int(PORT) if PORT.isdigit() and 0 < int(PORT) < 65536 else 8080
GREEN, RED, BOLD, DIM, END = "\033[32m", "\033[31m", "\033[1m", "\033[2m", "\033[0m"

WGCF = "https://github.com/ViRb3/wgcf/releases/download/v2.3.1/wgcf_2.3.1_{}_{}{}"
WIREPROXY = "https://github.com/windtf/wireproxy/releases/download/v1.1.3/wireproxy_{}_{}.tar.gz"
SHA256 = {'wireproxy_windows_amd64.tar.gz': 'bce041ea9fe0f8a3351301dcbe29cdf6a523bb25cf9c62f17ebb5699a8051d0f', 'wgcf_2.3.1_windows_amd64.exe': 'e222fd9443d7cb3264d825a3e86967797fc9c938507c5d93e3cc21e4aed11dcc', 'wireproxy_linux_amd64.tar.gz': 'e88c1d090740373fc606c1bafd81d9a5eadc642cce5667616e20e9d7a444f51c', 'wgcf_2.3.1_linux_amd64': '4fb7a136aa470ece11d17949c7db07b040ec9c604742dc8680bcf1889f85d0c8', 'wireproxy_linux_arm64.tar.gz': '370e00bd2167960d1ecd1c3c1439715bbaa94a0a110a2040468670c9af6021b6', 'wgcf_2.3.1_linux_arm64': '710ab2d8ac145d81a4cf0c11bdb0e05914f77ae2a45f67b87e718d84b4cb7301'}


def listening(port):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def find(name):
    local = WARP_DIR / (name + EXE)
    return str(local) if local.exists() else shutil.which(name)


def download(url):
    print(f"  Downloading {url.rsplit('/', 1)[-1]}...")
    with urllib.request.urlopen(url, timeout=60) as reply:
        data = reply.read()
    if hashlib.sha256(data).hexdigest() != SHA256[url.rsplit("/", 1)[-1]]:
        raise ValueError("checksum mismatch, not installing")
    return data


def save_binary(name, data):
    path = WARP_DIR / (name + EXE)
    path.write_bytes(data)
    path.chmod(0o755)


def install():
    print("Installing packages...")
    return subprocess.run([shutil.which("npm"), "ci"], cwd=ROOT).returncode == 0


def setup_warp():
    """Installs and configures anything WARP is missing."""
    config = WARP_DIR / "wireproxy.conf"
    if find("wireproxy") and config.exists():
        return
    system = platform.system().lower()
    arch = {"x86_64": "amd64", "amd64": "amd64", "aarch64": "arm64"}.get(platform.machine().lower())
    if not arch or not (system == "linux" or (system == "windows" and arch == "amd64")):
        print(f"{RED}Automatic WARP setup works on Linux (x86_64 or arm64) and 64-bit Intel/AMD Windows.{END}")
        return
    WARP_DIR.mkdir(parents=True, exist_ok=True)
    if not find("wireproxy"):
        with tarfile.open(fileobj=io.BytesIO(download(WIREPROXY.format(system, arch)))) as archive:
            save_binary("wireproxy", archive.extractfile("wireproxy" + EXE).read())
    profile = WARP_DIR / "wgcf-profile.conf"
    if not profile.exists():
        if not find("wgcf"):
            save_binary("wgcf", download(WGCF.format(system, arch, EXE)))
        if not (WARP_DIR / "wgcf-account.toml").exists():
            print("WARP needs a free account. Terms: https://www.cloudflare.com/application/terms/")
            if input("Accept them and create it? [Y/n] ").strip().lower() not in ("", "y", "yes"):
                return
            subprocess.run([find("wgcf"), "register", "--accept-tos"], cwd=WARP_DIR, check=True)
        subprocess.run([find("wgcf"), "generate"], cwd=WARP_DIR, check=True)
    profile.write_text(re.sub(r"(?m)^MTU.*$", "MTU = 1280", profile.read_text()))
    config.write_text(f"WGConfig = {profile}\n\n[Socks5]\nBindAddress = 127.0.0.1:{WARP_PORT}\n")
    for secret in WARP_DIR.glob("wgcf-*"):
        secret.chmod(0o700 if secret.name == "wgcf" + EXE else 0o600)
    print(f"{GREEN}WARP is set up.{END}")


def check_setup():
    if WINDOWS:
        os.system("")  # turns on colors in the Windows console
    print("Checking setup...")
    missing = [tool for tool in ("node", "npm", "curl") if not shutil.which(tool)]
    if missing:
        sys.exit(f"{RED}Please install: {', '.join(missing)}{END}")
    if not (ROOT / "node_modules").exists() and not install():
        sys.exit(f"{RED}Package install failed. See the error above.{END}")
    try:
        setup_warp()
    except (OSError, ValueError, KeyError, tarfile.TarError, subprocess.SubprocessError) as error:
        print(f"{RED}WARP setup failed: {error}\nDirect mode still works.{END}")


def tunnel_works():
    """An open port isn't enough: check that traffic really goes through WARP."""
    reply = subprocess.run(["curl", "-s", "-m", "8", "-x", f"socks5h://127.0.0.1:{WARP_PORT}",
                            "https://www.cloudflare.com/cdn-cgi/trace"],
                           capture_output=True, text=True).stdout
    return "warp=on" in reply or "warp=plus" in reply


def stop_tunnel():
    kill(WARP_PORT, "wireproxy -c")
    for _ in range(10):
        if not listening(WARP_PORT):
            return
        time.sleep(0.3)


def start_tunnel():
    if listening(WARP_PORT):
        if tunnel_works():
            return True
        stop_tunnel()
        if listening(WARP_PORT):
            print(f"{RED}Something else is using port {WARP_PORT}.{END}")
            return False
    binary = find("wireproxy")
    profile = WARP_DIR / "wgcf-profile.conf"
    if not binary or not (WARP_DIR / "wireproxy.conf").exists() or not profile.exists():
        print(f"{RED}WARP isn't set up.{END}")
        return False
    original = profile.read_text()
    current = re.search(r"(?m)^Endpoint *= *(\S+)", original)
    others = [f"{host}:{port}" for host in ("engage.cloudflareclient.com", "162.159.192.1")
              for port in (2408, 500, 1701, 4500)]
    endpoints = list(dict.fromkeys(([current[1]] if current else []) + others))
    for endpoint in endpoints:
        print(f"Trying WARP endpoint {endpoint}...")
        profile.write_text(re.sub(r"(?m)^Endpoint.*$", f"Endpoint = {endpoint}", original))
        with open(WARP_DIR / "wireproxy.log", "w") as log:
            subprocess.Popen([binary, "-c", "wireproxy.conf"], cwd=WARP_DIR,
                             stdout=log, stderr=log, start_new_session=True,
                             creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if WINDOWS else 0)
        for _ in range(10):
            time.sleep(0.5)
            if listening(WARP_PORT):
                break
        if tunnel_works():
            print(f"{GREEN}WARP is connected.{END}")
            return True
        stop_tunnel()
    profile.write_text(original)
    print(f"{RED}WARP couldn't connect on any endpoint. This network is probably blocking it. "
          f"Use option 2 (direct). Log: {WARP_DIR / 'wireproxy.log'}{END}")
    return False


def make_public():
    """In Codespaces, share the port once the server is up."""
    name = os.environ.get("CODESPACE_NAME")
    if not name:
        return
    for _ in range(8):
        time.sleep(3)
        if not listening(PORT):
            continue
        try:
            done = subprocess.run(["gh", "codespace", "ports", "visibility", f"{PORT}:public", "-c", name],
                                  capture_output=True, timeout=30).returncode == 0
        except (OSError, subprocess.SubprocessError):
            done = False
        if done:
            domain = os.environ.get("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN", "app.github.dev")
            print(f"\n{GREEN}Public link: https://{name}-{PORT}.{domain}{END}\n")
            return
    print(f"\n{RED}Couldn't make the port public. In the Ports tab, right-click {PORT} > "
          f"Port Visibility > Public.{END}\n")


def kill(port, pattern):
    """Stops Willow's process. Windows has no pkill, so find it by its port."""
    if not WINDOWS:
        subprocess.run(["pkill", "-f", pattern])
        return
    program = "node" if "node" in pattern else "wireproxy"
    subprocess.run(["powershell", "-NoProfile", "-Command",
                    f"Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction SilentlyContinue | "
                    "ForEach-Object { Get-Process -Id $_.OwningProcess } | "
                    f"Where-Object ProcessName -eq '{program}' | Stop-Process -Force"])


def stop_server():
    kill(PORT, "node server.js")
    for _ in range(10):
        if not listening(PORT):
            return True
        time.sleep(0.3)
    return False


def run_server(env, warp):
    """Keeps the tunnel up and restarts the server if it crashes."""
    crashes = []
    while True:
        server = subprocess.Popen(["node", "server.js"], cwd=ROOT, env=env)
        try:
            while server.poll() is None:
                time.sleep(5)
                if warp and server.poll() is None and not listening(WARP_PORT):
                    print("The WARP tunnel dropped, restarting it...")
                    start_tunnel()
        except KeyboardInterrupt:
            server.wait()
            print("\nServer stopped.")
            return
        if server.returncode <= 0:
            return
        crashes = [t for t in crashes if time.time() - t < 60] + [time.time()]
        if len(crashes) > 3:
            print(f"{RED}The server keeps crashing. Read the error above.{END}")
            return
        print("The server crashed, restarting...")
        time.sleep(2)


def start(warp):
    if listening(PORT) and not stop_server():
        print(f"{RED}Something else is using port {PORT}.{END}")
        return
    env = dict(os.environ, PORT=str(PORT))
    env.pop("PROXY_URL", None)
    if warp:
        if not start_tunnel():
            return
        env["PROXY_URL"] = f"socks5h://127.0.0.1:{WARP_PORT}"
    print(f"{GREEN}Willow is starting. Press Ctrl+C to stop it.{END}\n")
    threading.Thread(target=make_public, daemon=True).start()
    run_server(env, warp)


def status():
    def dot(up):
        return f"{GREEN}● running{END}" if up else f"{RED}● stopped{END}"
    print(f"\nWillow (port {PORT}):  {dot(listening(PORT))}")
    print(f"WARP tunnel ({WARP_PORT}): {dot(listening(WARP_PORT))}")
    proxies = [("Direct IP", [])]
    if listening(WARP_PORT):
        proxies.append(("WARP IP", ["-x", f"socks5h://127.0.0.1:{WARP_PORT}"]))
    for label, proxy in proxies:
        ip = subprocess.run(["curl", "-s", "-m", "8", *proxy, "https://api.ipify.org"],
                            capture_output=True, text=True).stdout
        print(f"{label}: {ip or 'unavailable'}")


def stop_all():
    stop_server()
    kill(WARP_PORT, "wireproxy -c")
    print("Stopped Willow and the WARP tunnel.")


MENU = [
    ("Start with WARP", "Sites see a Cloudflare WARP IP.", lambda: start(True)),
    ("Start direct", "No tunnel. Sites see this machine's IP.", lambda: start(False)),
    ("Status", "Shows what's running and your IPs.", status),
    ("Stop everything", "Stops the server and the tunnel.", stop_all),
    ("Reinstall packages", "Use it if Willow won't start.", install),
]


def main():
    shortcuts = {"warp": True, "direct": False}
    if len(sys.argv) > 1 and sys.argv[1] not in shortcuts:
        sys.exit("Usage: python3 start.py [warp|direct]")
    check_setup()
    if len(sys.argv) > 1:
        return start(shortcuts[sys.argv[1]])
    while True:
        print(f"\n{GREEN}{BOLD}  ❄  W I L L O W  ❄{END}\n")
        for number, (name, about, _) in enumerate(MENU, 1):
            print(f"  {BOLD}{number}{END}  {name}\n     {DIM}{about}{END}")
        print(f"  {BOLD}q{END}  Quit")
        choice = input("\nPick one: ").strip().lower()
        if choice == "q":
            return
        if choice.isdigit() and 1 <= int(choice) <= len(MENU):
            try:
                MENU[int(choice) - 1][2]()
            except (OSError, subprocess.SubprocessError) as error:
                print(f"{RED}That didn't work: {error}{END}")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print()
