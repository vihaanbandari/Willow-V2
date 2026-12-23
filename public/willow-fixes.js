// Loaded after app.js.

// Keep "new tab" links and popups inside the proxy frame.
window.willowKeepInFrame = (frameWindow) => {
    try {
        if (frameWindow.willowPatched) return;
        frameWindow.willowPatched = true;
        const isTop = frameWindow === document.getElementById("proxyFrame").contentWindow;
        const leaves = (target) => {
            const name = (target || "").toLowerCase();
            return name === "_blank" || (isTop && (name === "_top" || name === "_parent"));
        };
        const retarget = (event) => {
            const element = event.target?.closest?.("a[href], area[href], form");
            if (!element) return;
            const target = element.getAttribute("target")
                || frameWindow.document.querySelector("base[target]")?.getAttribute("target");
            const modified = event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1;
            if (!leaves(target) && !modified) return;
            element.setAttribute("target", "_self");
            if (modified && element.href) {
                event.preventDefault();
                element.click();
            }
        };
        for (const type of ["click", "auxclick", "submit"]) {
            frameWindow.addEventListener(type, (event) => {
                if (type === "auxclick" && event.button !== 1) return;
                retarget(event);
            }, true);
        }
        const open = frameWindow.open;
        frameWindow.open = function (url, target, features) {
            if (!url || String(url) === "about:blank") return open.call(frameWindow, url, target, features);
            return open.call(frameWindow, url, "_self");
        };
    } catch (error) {
        if (error.name !== "SecurityError") console.warn("[Willow] Could not keep links in the frame.", error);
    }
};
document.getElementById("proxyFrame").addEventListener("load", (event) => {
    window.willowKeepInFrame(event.target.contentWindow);
});

// Open the site named in /#go=... (used by new tabs).
if (location.hash.startsWith("#go=")) {
    const raw = location.hash.slice(4);
    history.replaceState(null, "", location.pathname);
    Promise.allSettled([scramjetControllerReady, window.uvServiceWorkerReady]).then(async () => {
        for (let i = 0; i < 50 && selectedProxyEngine() === "ultraviolet" && !proxyReady; i++) {
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        try {
            openTarget(decodeURIComponent(raw));
        } catch (error) {
            console.error("[Willow] Bad link.", error);
        }
    });
}

// Hide a harmless, very noisy transport warning.
(() => {
    const warn = console.warn;
    console.warn = (...args) => {
        if (String(args[0]).includes("DATA packet for a stream which doesn't exist")) return;
        warn(...args);
    };
})();

// One-click repair for stale browser data. Favorites and history are kept.
(() => {
    const button = Object.assign(document.createElement("button"), {
        type: "button", className: "text-button", textContent: "Reset proxy"
    });
    button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = "Resetting…";
        try {
            for (const worker of await navigator.serviceWorker.getRegistrations()) await worker.unregister();
            for (const key of await caches.keys()) await caches.delete(key);
            for (const db of (await indexedDB.databases?.()) || []) indexedDB.deleteDatabase(db.name);
        } catch (error) {
            console.error("[Willow] Reset failed.", error);
        }
        location.reload();
    });
    document.querySelector(".dashboard-footer")?.append(button);
})();
