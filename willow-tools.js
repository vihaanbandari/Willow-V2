import { execFile } from "node:child_process";

const curl = (url) => new Promise((resolve) => {
    const proxy = process.env.PROXY_URL;
    const args = ["-sL", "--max-time", "15", "-A", "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36",
        "-w", "\n%{http_code} %{url_effective}", ...(proxy ? ["-x", proxy] : []), url];
    execFile("curl", args, { maxBuffer: 20e6 }, (error, out = "") => {
        const cut = out.lastIndexOf("\n");
        const [code, finalUrl = ""] = out.slice(cut + 1).split(" ");
        resolve({ ok: !error, code: Number(code), finalUrl, body: out.slice(0, cut) });
    });
});

async function check() {
    const [ip, google, youtube] = await Promise.all([
        curl("https://api.ipify.org"),
        curl("https://www.google.com/search?q=weather"),
        curl("https://www.youtube.com/watch?v=jNQXAC9IVRw")
    ]);
    const fine = (r) => r.ok && r.code < 400 && !r.finalUrl.includes("/sorry/")
        && !/confirm you.{1,8}re not a bot|detected unusual traffic/i.test(r.body);
    return { ip: ip.ok && ip.code === 200 ? ip.body.trim() : null, ok: fine(google) && fine(youtube) };
}

// Cached so page reloads don't hammer Google and get the IP flagged.
let cache, cachedAt = 0;
function status() {
    if (!cache || Date.now() - cachedAt > 60000) {
        cachedAt = Date.now();
        cache = check();
    }
    return cache;
}

export function addWillowTools(app) {
    app.get("/api/status", async (req, res) => res.json(await status()));
}
