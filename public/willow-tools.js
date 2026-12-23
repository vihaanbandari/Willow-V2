(() => {
    const button = (text, onClick) => {
        const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, className: "developer-mode-toggle" });
        b.addEventListener("click", onClick);
        return b;
    };
    const info = document.createElement("span");
    info.style.cssText = "display:inline-flex;align-items:center;gap:8px;font-size:12px;white-space:nowrap";
    const dot = document.createElement("span");
    dot.style.cssText = "width:8px;height:8px;border-radius:50%;background:#888";
    const text = document.createElement("span");
    text.textContent = "…";
    info.append(dot, text);
    async function load(url, options) {
        let data = {};
        try {
            data = await (await fetch(url, options)).json();
        } catch (error) {
            console.warn("[Willow] IP check failed.", error);
        }
        if (data.error) return showToast(data.error, "error");
        text.textContent = data.ip || "No IP";
        dot.style.background = data.ok ? "#22c55e" : "#ef4444";
        info.title = data.ok ? "Google and YouTube are reachable" : "Google or YouTube is blocked or unreachable";
    }
    document.querySelector(".topbar-actions").prepend(info);

    const summarize = () => {
        const seen = diagnosticEntries.map((entry) => entry.text);
        const groups = new Map();
        for (const line of seen) {
            const time = line.match(/\d{4}-\d\d-\d\dT[\d:.]+Z|\d\d:\d\d:\d\d/)?.[0] || "";
            const urls = line.match(/https?:\/\/[^\s"')]+/g) || [];
            const key = line.replace(time, "").replace(/https?:\/\/[^\s"')]+/g, "<url>").trim();
            const group = groups.get(key) || { count: 0, first: time, last: time, urls: new Set() };
            group.count++;
            group.last = time;
            urls.forEach((u) => group.urls.add(u));
            groups.set(key, group);
        }
        return `${seen.length} entries, ${groups.size} unique\n\n` + [...groups].map(([key, g]) =>
            `[x${g.count}] ${g.first} to ${g.last}\n${key}\n${[...g.urls].map((u) => "  " + u).join("\n")}`).join("\n\n");
    };
    const summaryButton = button("Summarize", async () => {
        const text = summarize();
        const box = Object.assign(document.createElement("dialog"), { innerHTML: "<pre></pre>" });
        box.style.cssText = "width:90vw;max-height:80vh;overflow:auto";
        box.firstChild.textContent = text;
        box.firstChild.style.whiteSpace = "pre-wrap";
        box.prepend(button("Copy", () => navigator.clipboard.writeText(text)), button("Close", () => box.remove()));
        document.body.append(box);
        box.showModal();
    });
    document.querySelector(".developer-console-controls").append(summaryButton);
    load("/api/status");
    setInterval(() => load("/api/status"), 60000);
})();
