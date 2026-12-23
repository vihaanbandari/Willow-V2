const STORAGE = {
    theme: "willow.theme",
    engine: "willow.engine",
    developerMode: "willow.developerMode",
    favorites: "willow.favorites",
    recents: "willow.recents",
    lastUrl: "willow.lastUrl"
};
const MAX_FAVORITES = 12;
const MAX_RECENTS = 8;
const MAX_DIAGNOSTICS = 1000;

const elements = {
    body: document.body,
    root: document.documentElement,
    dashboard: document.getElementById("dashboard"),
    proxyView: document.getElementById("proxyView"),
    proxyFrame: document.getElementById("proxyFrame"),
    addressForm: document.getElementById("addressForm"),
    addressInput: document.getElementById("proxyAddress"),
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("urlInput"),
    searchButton: document.getElementById("searchButton"),
    searchEngine: document.getElementById("searchEngine"),
    searchMessage: document.getElementById("searchMessage"),
    connectionStatus: document.getElementById("connectionStatus"),
    connectionLabel: document.getElementById("connectionLabel"),
    proxyEngineSelect: document.getElementById("proxyEngineSelect"),
    proxyEngineSelectToolbar: document.getElementById("proxyEngineSelectToolbar"),
    uvTransportControl: document.querySelector('[for="transportSelect"]'),
    uvTransportControlToolbar: document.querySelector('[for="proxyTransportSelect"]'),
    scramjetTransportControl: document.querySelector('[for="scramjetTransportSelect"]'),
    scramjetTransportControlToolbar: document.querySelector('[for="scramjetTransportSelectToolbar"]'),
    scramjetTransportSelect: document.getElementById("scramjetTransportSelect"),
    scramjetTransportSelectToolbar: document.getElementById("scramjetTransportSelectToolbar"),
    transportSelect: document.getElementById("transportSelect"),
    proxyTransportSelect: document.getElementById("proxyTransportSelect"),
    themeButton: document.getElementById("themeButton"),
    themeIcon: document.getElementById("themeIcon"),
    favoritesList: document.getElementById("favoritesList"),
    favoritesEmpty: document.getElementById("favoritesEmpty"),
    favoriteCount: document.getElementById("favoriteCount"),
    recentList: document.getElementById("recentList"),
    historyEmpty: document.getElementById("historyEmpty"),
    clearHistory: document.getElementById("clearHistory"),
    resumeLast: document.getElementById("resumeLast"),
    proxyTitle: document.getElementById("proxyTitle"),
    proxyAddress: document.getElementById("proxyAddress"),
    locationStatus: document.querySelector(".location-status"),
    loadingTrack: document.getElementById("loadingTrack"),
    frameStatus: document.getElementById("frameStatus"),
    frameError: document.getElementById("frameError"),
    frameErrorMessage: document.getElementById("frameErrorMessage"),
    toast: document.getElementById("toast"),
    developerModeToggle: document.getElementById("developerModeToggle"),
    developerModeToolbar: document.getElementById("developerModeToolbar"),
    developerConsole: document.getElementById("developerConsole"),
    developerConsoleOutput: document.getElementById("developerConsoleOutput"),
    developerConsoleCollapse: document.getElementById("collapseDeveloperConsole"),
    copyConsoleLogs: document.getElementById("copyConsoleLogs"),
    clearConsoleLogs: document.getElementById("clearConsoleLogs"),
    developerConsoleFilters: [...document.querySelectorAll("[data-console-filter]")]
};

let connection = null;
let proxyReady = false;
let proxySetupError = null;
let scramjetController = null;
let scramjetFrame = null;
let scramjetControllerReady = null;
let scramjetSetupError = null;
let activeProxyEngine = "scramjet";
let developerMode = false;
let consoleFilter = "all";
let setupAttempt = 0;
let currentTargetUrl = "";
let loadingTimer = 0;
let frameStatusTimer = 0;
let toastTimer = 0;
let observedFrameWindow = null;
let originalConsoleMethods = null;
let wispWebSocketInstrumented = false;
let developerConsoleObserver = null;
const diagnosticEntries = [];

function showToast(message, kind = "info") {
    window.clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.dataset.kind = kind;
    elements.toast.hidden = false;
    toastTimer = window.setTimeout(() => {
        elements.toast.hidden = true;
    }, 3600);
}

function readStorage(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch (error) {
        console.warn(`[Willow] Could not read local preference "${key}".`, error);
        return fallback;
    }
}

function readJson(key, fallback) {
    const raw = readStorage(key, null);
    if (raw === null) return fallback;
    try {
        const value = JSON.parse(raw);
        return Array.isArray(value) ? value : fallback;
    } catch (error) {
        console.warn(`[Willow] Stored list "${key}" is invalid and will be ignored.`, error);
        return fallback;
    }
}

function writeStorage(key, value) {
    try {
        localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
        return true;
    } catch (error) {
        console.error(`[Willow] Could not save local preference "${key}".`, error);
        showToast("Willow couldn’t save that preference in this browser.", "error");
        return false;
    }
}

function setConnectionState(state, label, message = label) {
    elements.connectionStatus.dataset.state = state;
    elements.connectionLabel.textContent = label;
    elements.searchMessage.textContent = message;
    elements.searchMessage.dataset.state = state;
}

function setSearchMessage(message, state = "") {
    elements.searchMessage.textContent = message;
    elements.searchMessage.dataset.state = state;
}

function withTimeout(promise, message, milliseconds = 15000) {
    let timer;
    return Promise.race([
        promise,
        new Promise((resolve, reject) => {
            timer = window.setTimeout(() => reject(new Error(message)), milliseconds);
        })
    ]).finally(() => window.clearTimeout(timer));
}

function stringifyDiagnosticValue(value) {
    if (
        value instanceof Error
        || (typeof DOMException !== "undefined" && value instanceof DOMException)
    ) {
        const message = `${value.name}: ${value.message}`;
        const stack = value.stack;
        return stack && !stack.includes(message) ? `${message}\n${stack}` : stack || message;
    }
    if (typeof value === "string") return value;
    try {
        const serialized = JSON.stringify(value);
        return serialized === undefined ? String(value) : serialized;
    } catch {
        return String(value);
    }
}

function currentTransportLabel() {
    if (activeProxyEngine === "scramjet") {
        return "libcurl";
    }
    return elements.transportSelect.value || "epoxy";
}

function matchesConsoleFilter(entry) {
    if (consoleFilter === "errors") return entry.level === "error";
    if (consoleFilter === "warnings") return entry.level === "warning";
    if (consoleFilter === "network") return entry.category === "network";
    return true;
}

function renderConsoleEntries() {
    elements.developerConsoleOutput.replaceChildren();
    for (const entry of diagnosticEntries) {
        if (!matchesConsoleFilter(entry)) continue;
        const line = document.createElement("li");
        line.dataset.level = entry.level;
        line.dataset.category = entry.category;
        line.textContent = entry.text;
        elements.developerConsoleOutput.append(line);
    }
    elements.developerConsoleOutput.scrollTop = elements.developerConsoleOutput.scrollHeight;
}

function recordDiagnostic(level, category, message, details) {
    const engine = activeProxyEngine.toUpperCase();
    const transport = currentTransportLabel().toUpperCase();
    const target = currentTargetUrl || "(no target)";
    const detailText = details === undefined ? "" : ` ${stringifyDiagnosticValue(details)}`;
    const entry = {
        level,
        category,
        text: `${new Date().toISOString()} [${engine}/${transport}] [${target}] ${message}${detailText}`
    };
    diagnosticEntries.push(entry);
    if (diagnosticEntries.length > MAX_DIAGNOSTICS) diagnosticEntries.shift();

    if (!developerMode || !matchesConsoleFilter(entry)) return;
    const line = document.createElement("li");
    line.dataset.level = entry.level;
    line.dataset.category = entry.category;
    line.textContent = entry.text;
    elements.developerConsoleOutput.append(line);
    while (elements.developerConsoleOutput.childElementCount > MAX_DIAGNOSTICS) {
        elements.developerConsoleOutput.firstElementChild.remove();
    }
    elements.developerConsoleOutput.scrollTop = elements.developerConsoleOutput.scrollHeight;
}

function installWispWebSocketInstrumentation() {
    if (wispWebSocketInstrumented || typeof window.WebSocket !== "function") return;
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = new Proxy(NativeWebSocket, {
        construct(target, args, newTarget) {
            const socket = Reflect.construct(target, args, newTarget);
            let endpoint;
            try {
                endpoint = new URL(String(args[0]), location.href);
            } catch {
                return socket;
            }
            if (!endpoint.pathname.endsWith("/wisp/")) return socket;

            const url = endpoint.href;
            recordDiagnostic("log", "network", "Wisp WebSocket connecting", url);
            socket.addEventListener("open", () => {
                recordDiagnostic("log", "network", "Wisp WebSocket open", url);
            });
            socket.addEventListener("error", () => {
                recordDiagnostic("error", "network", "Wisp WebSocket error", url);
            });
            socket.addEventListener("close", (event) => {
                recordDiagnostic("warning", "network", "Wisp WebSocket closed", {
                    url,
                    code: event.code,
                    reason: event.reason
                });
            });
            return socket;
        }
    });
    wispWebSocketInstrumented = true;
}

function installDiagnosticInstrumentation() {
    originalConsoleMethods = {
        log: console.log.bind(console),
        warn: console.warn.bind(console),
        error: console.error.bind(console)
    };
    for (const [method, level, category] of [
        ["log", "log", "console"],
        ["warn", "warning", "warnings"],
        ["error", "error", "errors"]
    ]) {
        const original = originalConsoleMethods[method];
        console[method] = (...args) => {
            original(...args);
            recordDiagnostic(level, category, args.map(stringifyDiagnosticValue).join(" "));
        };
    }

    window.onerror = (message, source, line, column, error) => {
        recordDiagnostic("error", "errors", "Main page runtime exception", {
            message: String(message),
            source,
            line,
            column,
            error: stringifyDiagnosticValue(error)
        });
        originalConsoleMethods.error("Willow runtime exception", message, source, line, column, error);
        return false;
    };
    navigator.serviceWorker?.addEventListener("message", (event) => {
        if (event.data?.type === "willow-scramjet-error") {
            recordDiagnostic("error", "network", "Scramjet service worker routing failed", {
                url: event.data.requestUrl,
                error: event.data.message
            });
        }
    });
    installWispWebSocketInstrumentation();
}

function setConsoleFilter(filter) {
    consoleFilter = filter;
    for (const button of elements.developerConsoleFilters) {
        button.setAttribute("aria-pressed", String(button.dataset.consoleFilter === filter));
    }
    renderConsoleEntries();
}

function setDeveloperMode(enabled) {
    developerMode = enabled;
    document.documentElement.classList.toggle("developer-mode", enabled);
    elements.developerConsole.hidden = !enabled;
    elements.developerModeToggle.setAttribute("aria-pressed", String(enabled));
    elements.developerModeToolbar.setAttribute("aria-pressed", String(enabled));
    writeStorage(STORAGE.developerMode, String(enabled));

    if (scramjetController) {
        scramjetController.scramjetConfig.flags.captureErrors = false;
    }
    if (enabled) {
        if (!developerConsoleObserver && "ResizeObserver" in window) {
            developerConsoleObserver = new ResizeObserver((entries) => {
                const height = Math.round(entries[0].contentRect.height);
                document.documentElement.style.setProperty("--developer-console-height", `${height}px`);
            });
            developerConsoleObserver.observe(elements.developerConsole);
        }
        renderConsoleEntries();
    }
}

function setConsoleCollapsed(collapsed) {
    elements.developerConsole.dataset.collapsed = String(collapsed);
    elements.developerConsoleCollapse.textContent = collapsed ? "Expand" : "Collapse";
    elements.developerConsoleCollapse.setAttribute("aria-expanded", String(!collapsed));
}

async function copyConsoleLogs() {
    try {
        await navigator.clipboard.writeText(diagnosticEntries.map((entry) => entry.text).join("\n"));
        showToast("Developer console logs copied.");
    } catch (error) {
        console.error("[Willow] Could not copy developer console logs.", error);
        showToast("Could not copy console logs. Check clipboard permissions.", "error");
    }
}

function clearConsoleLogs() {
    diagnosticEntries.length = 0;
    elements.developerConsoleOutput.replaceChildren();
}

function proxyEndpoints() {
    const secure = location.protocol === "https:";
    return {
        bare: `${secure ? "https" : "http"}://${location.host}/bare/`,
        wisp: `${secure ? "wss" : "ws"}://${location.host}/wisp/`
    };
}

async function createScramjetTransport() {
    const LibcurlClient = window.LibcurlTransport?.LibcurlClient;
    if (!LibcurlClient) throw new Error("The Libcurl transport library did not load.");
    const transport = new LibcurlClient({ wisp: proxyEndpoints().wisp });
    await withTimeout(
        transport.init(),
        "Libcurl transport initialization timed out."
    );
    return transport;
}

async function initializeScramjet() {
    if (!window.scramjetServiceWorkerReady) {
        throw new Error("The Scramjet service worker is unavailable.");
    }
    const registration = await withTimeout(
        window.scramjetServiceWorkerReady,
        "Scramjet service worker readiness timed out."
    );
    const serviceworker = registration.active;
    if (!serviceworker) throw new Error("The Scramjet service worker is not active.");

    const Controller = window.$scramjetController?.Controller;
    const utils = window.$scramjetUtils;
    if (!Controller || !utils) {
        throw new Error("The Scramjet controller or utilities did not load.");
    }

    const transport = await createScramjetTransport();
    const controller = new Controller({
        serviceworker,
        transport,
        config: {
            prefix: "/~/sj/",
            scramjetPath: "/scramjet/scramjet.js",
            injectPath: "/scramjet/controller/controller.inject.js",
            wasmPath: "/scramjet/scramjet.wasm"
        },
        scramjetConfig: {
            flags: {
                captureErrors: false
            }
        }
    });
    await withTimeout(controller.wait(), "Scramjet controller readiness timed out.");

    const {
        CatchEscapedLinksPlugin,
        HttpCachePlugin,
        ManagedPlugin,
        UrlWatcherPlugin
    } = utils;
    if (!CatchEscapedLinksPlugin || !HttpCachePlugin || !ManagedPlugin || !UrlWatcherPlugin) {
        throw new Error("Scramjet utility plugins did not load.");
    }

    class WillowDiagnosticPlugin extends ManagedPlugin {
        constructor() {
            super("willow-diagnostics", []);
        }

        install(frame) {
            super.install(frame);
            this.tap(frame.hooks.error.request, (context, props) => {
                const error = context.error;
                const status = props.setResponse?.status
                    ?? error?.status
                    ?? error?.statusCode;
                recordDiagnostic("error", "network", "Scramjet request failed", {
                    url: context.rawrequest.rawUrl,
                    status,
                    error: stringifyDiagnosticValue(error)
                });
            });
            this.tap(frame.hooks.fetch.response, (context, props) => {
                const response = props.response;
                if (response.status < 400) return;
                recordDiagnostic("error", "network", "Scramjet sub-resource returned an error", {
                    url: context.parsed.url.href,
                    status: response.status,
                    statusText: response.statusText
                });
            });
            this.tap(frame.hooks.init.post, ({ window: frameWindow, client }) => {
                window.willowKeepInFrame?.(frameWindow);
                frameWindow.addEventListener("error", (event) => {
                    recordDiagnostic("error", "errors", "Scramjet proxied script exception", {
                        target: client.url.href,
                        message: event.message,
                        source: event.filename,
                        line: event.lineno,
                        column: event.colno,
                        error: stringifyDiagnosticValue(event.error)
                    });
                });
                frameWindow.addEventListener("unhandledrejection", (event) => {
                    // Sites reject with empty values all the time; there's nothing to act on.
                    if (stringifyDiagnosticValue(event.reason) === "{}") return;
                    recordDiagnostic("error", "errors", "Scramjet proxied unhandled rejection", {
                        target: client.url.href,
                        reason: stringifyDiagnosticValue(event.reason)
                    });
                });
            });
        }
    }

    let frame;
    const escapedLinks = new CatchEscapedLinksPlugin((url) => {
        if (!frame) return url;
        return `${frame.prefix}${controller.config.codec.encode(url.href)}`;
    });
    const urlWatcher = new UrlWatcherPlugin((url) => {
        recordDiagnostic("log", "network", "Scramjet URL changed", url);
        if (activeProxyEngine === "scramjet") updateProxyLocation(url);
    });
    frame = controller.createFrame(elements.proxyFrame, {
        plugins: [
            new HttpCachePlugin(),
            escapedLinks,
            urlWatcher,
            new WillowDiagnosticPlugin()
        ]
    });
    scramjetController = controller;
    scramjetFrame = frame;
    return scramjetFrame;
}

async function configureTransport() {
    const attempt = ++setupAttempt;
    const selected = "epoxy";
    proxyReady = false;
    proxySetupError = null;
    elements.transportSelect.value = selected;
    elements.proxyTransportSelect.value = selected;
    elements.transportSelect.disabled = true;
    elements.proxyTransportSelect.disabled = true;
    elements.searchButton.disabled = true;
    setConnectionState("busy", `Starting ${selected}`, "Preparing the proxy connection…");

    try {
        if (!connection) throw new Error("The proxy transport library did not load.");
        if (!window.uvServiceWorkerReady) throw new Error("The proxy service worker is unavailable.");
        await withTimeout(window.uvServiceWorkerReady, "Service worker readiness timed out.");

        await withTimeout(
            connection.setTransport("/epoxy/index.mjs", [{ wisp: proxyEndpoints().wisp }]),
            `${selected} transport setup timed out.`
        );

        if (attempt !== setupAttempt) return false;
        proxyReady = true;
        elements.transportSelect.value = selected;
        elements.proxyTransportSelect.value = selected;
        elements.transportSelect.disabled = false;
        elements.proxyTransportSelect.disabled = false;
        elements.searchButton.disabled = false;
        setConnectionState("ready", `${selected} ready`, "Ready. Search the web or enter a website.");
        return true;
    } catch (error) {
        if (attempt !== setupAttempt) return false;
        proxySetupError = error;
        elements.transportSelect.disabled = false;
        elements.proxyTransportSelect.disabled = false;
        elements.searchButton.disabled = false;
        setConnectionState("error", "Connection issue", "Proxy setup failed. Choose a transport or retry.");
        console.error(`[Willow proxy] ${selected} setup failed.`, error);
        showToast(`Could not start ${selected}: ${error.message}`, "error");
        return false;
    }
}

function normalizeTarget(input, engine) {
    const value = input.trim();
    if (!value) throw new Error("Enter a website or search term first.");

    if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
        const url = new URL(value);
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            throw new Error("Only HTTP and HTTPS website links are supported.");
        }
        return url.href;
    }

    const domainPattern = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,})(?::\d+)?(?:[/?#].*)?$/i;
    if (domainPattern.test(value)) {
        const url = new URL(`https://${value}`);
        return url.href;
    }

    const query = encodeURIComponent(value);
    const searchUrls = {
        duckduckgo: `https://duckduckgo.com/?q=${query}`,
        google: `https://www.google.com/search?q=${query}`,
        bing: `https://www.bing.com/search?q=${query}`
    };
    return searchUrls[engine] || searchUrls.duckduckgo;
}

function makeUltravioletUrl(targetUrl) {
    if (!window.__uv$config?.prefix || !window.__uv$config?.encodeUrl) {
        throw new Error("Ultraviolet did not load. Refresh the page and try again.");
    }
    return window.__uv$config.prefix + window.__uv$config.encodeUrl(targetUrl);
}

function selectedProxyEngine() {
    return elements.proxyEngineSelect.value === "ultraviolet" ? "ultraviolet" : "scramjet";
}

function updateTransportControls(engine) {
    const usesScramjet = engine === "scramjet";
    elements.uvTransportControl.hidden = usesScramjet;
    elements.uvTransportControlToolbar.hidden = usesScramjet;
    elements.scramjetTransportControl.hidden = !usesScramjet;
    elements.scramjetTransportControlToolbar.hidden = !usesScramjet;
}

function setProxyEngine(engine) {
    const selected = engine === "ultraviolet" ? "ultraviolet" : "scramjet";
    elements.proxyEngineSelect.value = selected;
    elements.proxyEngineSelectToolbar.value = selected;
    if (elements.proxyView.hidden) activeProxyEngine = selected;
    updateTransportControls(selected);
    writeStorage(STORAGE.engine, selected);
    if (selected === "scramjet" && scramjetSetupError) {
        setSearchMessage("Scramjet is unavailable. Select Ultraviolet as a fallback.", "error");
        return;
    }
    setSearchMessage(
        selected === "scramjet"
            ? "Scramjet selected. Ultraviolet is available as a fallback."
            : "Ultraviolet selected.",
        "ready"
    );
}

function hostLabel(targetUrl) {
    try {
        return new URL(targetUrl).hostname.replace(/^www\./, "");
    } catch {
        return targetUrl;
    }
}

function getFrameTargetUrl() {
    try {
        const frameLocation = new URL(elements.proxyFrame.contentWindow.location.href);
        if (activeProxyEngine === "scramjet") {
            if (!scramjetFrame || !scramjetController) return currentTargetUrl;
            if (!frameLocation.pathname.startsWith(scramjetFrame.prefix)) return frameLocation.href;
            const encoded = frameLocation.pathname.slice(scramjetFrame.prefix.length);
            return new URL(scramjetController.config.codec.decode(encoded)).href;
        }
        const prefix = window.__uv$config.prefix;
        if (!frameLocation.pathname.startsWith(prefix)) return frameLocation.href;
        const encoded = decodeURIComponent(frameLocation.pathname.slice(prefix.length));
        const decoded = window.__uv$config.decodeUrl(encoded);
        return new URL(decoded).href;
    } catch {
        return currentTargetUrl;
    }
}

function setFrameLoading(loading, message = "Loading site…") {
    elements.loadingTrack.hidden = !loading;
    elements.locationStatus.dataset.state = loading ? "busy" : "ready";
    elements.frameStatus.textContent = message;
    elements.frameStatus.classList.toggle("visible", loading);
    if (loading) {
        elements.frameError.hidden = true;
        window.clearTimeout(loadingTimer);
        window.clearTimeout(frameStatusTimer);
        loadingTimer = window.setTimeout(() => {
            elements.frameStatus.textContent = "Still loading…";
        }, 12000);
    } else {
        window.clearTimeout(loadingTimer);
        window.clearTimeout(frameStatusTimer);
        frameStatusTimer = window.setTimeout(() => {
            if (!elements.proxyView.hidden) elements.frameStatus.classList.remove("visible");
        }, 1500);
    }
}

function updateProxyLocation(targetUrl = currentTargetUrl) {
    if (!targetUrl) return;
    currentTargetUrl = targetUrl;
    elements.proxyTitle.textContent = hostLabel(targetUrl);
    elements.addressInput.value = targetUrl;
    updateBookmarkButton();
}

function setRecentRecords(records) {
    return writeStorage(STORAGE.recents, records.slice(0, MAX_RECENTS));
}

function addRecent(targetUrl) {
    const recents = readJson(STORAGE.recents, []).filter((entry) => entry && entry.url !== targetUrl);
    recents.unshift({ url: targetUrl, visitedAt: Date.now() });
    setRecentRecords(recents);
    writeStorage(STORAGE.lastUrl, targetUrl);
    renderRecents();
    renderResumeButton();
}

function renderResumeButton() {
    const lastUrl = readStorage(STORAGE.lastUrl, "");
    if (!lastUrl) {
        elements.resumeLast.hidden = true;
        return;
    }
    try {
        const url = new URL(lastUrl);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Unsupported saved URL protocol.");
        elements.resumeLast.dataset.launch = url.href;
        elements.resumeLast.hidden = false;
    } catch (error) {
        console.warn("[Willow] Ignoring invalid saved session URL.", error);
        elements.resumeLast.hidden = true;
    }
}

async function openTarget(targetUrl, { record = true } = {}) {
    const engine = selectedProxyEngine();
    if (engine === "ultraviolet" && !proxyReady) {
        const message = proxySetupError
            ? "Ultraviolet isn’t ready. Change transports or wait for it to reconnect."
            : "Ultraviolet is still starting. Try again in a moment.";
        setSearchMessage(message, "error");
        showToast(message, "error");
        return;
    }

    try {
        const parsedTarget = new URL(targetUrl);
        if (parsedTarget.protocol !== "http:" && parsedTarget.protocol !== "https:") {
            throw new Error("Only HTTP and HTTPS website links are supported.");
        }
        targetUrl = parsedTarget.href;
        if (engine === "scramjet") {
            if (!scramjetControllerReady) throw new Error("Scramjet is still starting. Try again in a moment.");
            await withTimeout(scramjetControllerReady, "Scramjet controller readiness timed out.");
        }
        const proxyUrl = engine === "ultraviolet" ? makeUltravioletUrl(targetUrl) : null;
        currentTargetUrl = targetUrl;
        activeProxyEngine = engine;
        updateProxyLocation(targetUrl);
        elements.dashboard.hidden = true;
        elements.proxyView.hidden = false;
        elements.frameError.hidden = true;
        setFrameLoading(true);
        if (record) addRecent(targetUrl);
        if (engine === "scramjet") {
            scramjetFrame.go(targetUrl);
        } else {
            elements.proxyFrame.src = proxyUrl;
        }
        console.info("[Willow proxy] Opening", hostLabel(targetUrl), "with", engine);
    } catch (error) {
        console.error("[Willow proxy] Could not open the requested page.", error);
        showToast(error.message || "Could not open that page.", "error");
    }
}

function closeProxy() {
    elements.proxyFrame.src = "about:blank";
    elements.proxyView.hidden = true;
    elements.dashboard.hidden = false;
    const ready = selectedProxyEngine() === "scramjet" ? !scramjetSetupError : proxyReady;
    setSearchMessage(ready ? "Ready. Search the web or enter a website." : "Proxy connection needs attention.", ready ? "ready" : "error");
    elements.searchInput.focus();
}

function getFavorites() {
    return readJson(STORAGE.favorites, []).filter((entry) => entry && typeof entry.url === "string");
}

function isFavorite(targetUrl) {
    return getFavorites().some((entry) => entry.url === targetUrl);
}

function updateBookmarkButton() {
    const button = document.querySelector('[data-action="bookmark"]');
    if (!button) return;
    const saved = currentTargetUrl && isFavorite(currentTargetUrl);
    button.setAttribute("aria-pressed", String(Boolean(saved)));
    button.setAttribute("aria-label", saved ? "Remove favorite" : "Save favorite");
    button.title = saved ? "Remove favorite" : "Save favorite";
    button.querySelector("span").textContent = saved ? "★" : "☆";
}

function renderFavorites() {
    const favorites = getFavorites();
    elements.favoritesList.replaceChildren();
    elements.favoriteCount.textContent = String(favorites.length);
    elements.favoritesEmpty.hidden = favorites.length > 0;

    for (const favorite of favorites) {
        const item = document.createElement("li");
        item.className = "saved-item";

        const open = document.createElement("button");
        open.className = "saved-open";
        open.type = "button";
        open.dataset.openUrl = favorite.url;

        const favicon = document.createElement("span");
        favicon.className = "saved-favicon";
        favicon.setAttribute("aria-hidden", "true");
        favicon.textContent = hostLabel(favorite.url).charAt(0).toUpperCase();

        const title = document.createElement("strong");
        title.textContent = favorite.title || hostLabel(favorite.url);
        open.append(favicon, title);

        const remove = document.createElement("button");
        remove.className = "saved-remove";
        remove.type = "button";
        remove.dataset.removeFavorite = favorite.url;
        remove.setAttribute("aria-label", `Remove ${hostLabel(favorite.url)} from favorites`);
        remove.title = "Remove favorite";
        remove.textContent = "×";

        item.append(open, remove);
        elements.favoritesList.append(item);
    }
    updateBookmarkButton();
}

function relativeTime(timestamp) {
    if (!Number.isFinite(timestamp)) return "Recently";
    const seconds = Math.round((timestamp - Date.now()) / 1000);
    const units = [
        ["year", 31536000],
        ["month", 2592000],
        ["day", 86400],
        ["hour", 3600],
        ["minute", 60]
    ];
    for (const [unit, length] of units) {
        if (Math.abs(seconds) >= length) {
            return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / length), unit);
        }
    }
    return "Just now";
}

function renderRecents() {
    const recents = readJson(STORAGE.recents, [])
        .filter((entry) => entry && typeof entry.url === "string")
        .slice(0, MAX_RECENTS);
    elements.recentList.replaceChildren();
    elements.historyEmpty.hidden = recents.length > 0;

    for (const entry of recents) {
        const item = document.createElement("li");
        item.className = "saved-item";

        const open = document.createElement("button");
        open.className = "saved-open";
        open.type = "button";
        open.dataset.openUrl = entry.url;

        const favicon = document.createElement("span");
        favicon.className = "saved-favicon";
        favicon.setAttribute("aria-hidden", "true");
        favicon.textContent = "↗";

        const title = document.createElement("strong");
        title.textContent = hostLabel(entry.url);
        const time = document.createElement("small");
        time.textContent = relativeTime(entry.visitedAt);
        open.append(favicon, title, time);

        item.append(open);
        elements.recentList.append(item);
    }
}

function toggleFavorite(targetUrl = currentTargetUrl) {
    if (!targetUrl) return;
    const favorites = getFavorites();
    const existing = favorites.findIndex((entry) => entry.url === targetUrl);
    if (existing >= 0) {
        favorites.splice(existing, 1);
        if (!writeStorage(STORAGE.favorites, favorites)) return;
        showToast("Removed from favorites.");
    } else {
        favorites.unshift({ url: targetUrl, title: hostLabel(targetUrl) });
        if (!writeStorage(STORAGE.favorites, favorites.slice(0, MAX_FAVORITES))) return;
        showToast("Saved to favorites.");
    }
    renderFavorites();
}

function showFrameError(message) {
    elements.frameErrorMessage.textContent = message;
    elements.frameError.hidden = false;
    setFrameLoading(false);
    elements.locationStatus.dataset.state = "error";
    console.error("[Willow proxy] Page load failed.", message);
}

function toggleTheme() {
    const current = elements.root.dataset.theme || "dark";
    const next = current === "dark" ? "light" : "dark";
    elements.root.dataset.theme = next;
    elements.themeIcon.textContent = next === "dark" ? "☀" : "☾";
    elements.themeButton.setAttribute("aria-label", `Switch to ${next === "dark" ? "light" : "dark"} theme`);
    writeStorage(STORAGE.theme, next);
}

function restoreTheme() {
    const saved = readStorage(STORAGE.theme, "");
    const theme = saved === "light" || saved === "dark"
        ? saved
        : (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark");
    elements.root.dataset.theme = theme;
    elements.themeIcon.textContent = theme === "dark" ? "☀" : "☾";
}

function handleSearchSubmit(event) {
    event.preventDefault();
    let targetUrl;
    try {
        targetUrl = normalizeTarget(elements.searchInput.value, elements.searchEngine.value);
    } catch (error) {
        setSearchMessage(error.message, "error");
        showToast(error.message, "error");
        elements.searchInput.focus();
        return;
    }
    openTarget(targetUrl);
}

function handleAddressSubmit(event) {
    event.preventDefault();
    let targetUrl;
    try {
        targetUrl = normalizeTarget(elements.addressInput.value, elements.searchEngine.value);
    } catch (error) {
        showToast(error.message, "error");
        elements.addressInput.focus();
        elements.addressInput.select();
        return;
    }
    openTarget(targetUrl);
}

async function handleToolbarAction(action) {
    const frame = elements.proxyFrame;
    try {
        switch (action) {
            case "home":
                closeProxy();
                break;
            case "back":
                frame.contentWindow.history.back();
                break;
            case "forward":
                frame.contentWindow.history.forward();
                break;
            case "reload":
                if (!elements.proxyView.hidden) {
                    setFrameLoading(true, "Reloading site…");
                    frame.contentWindow.location.reload();
                }
                break;
            case "bookmark":
                toggleFavorite();
                break;
            case "copy":
                await navigator.clipboard.writeText(currentTargetUrl);
                showToast("Website address copied.");
                break;
            case "new-tab": {
                const currentProxyUrl = `/#go=${encodeURIComponent(currentTargetUrl)}`;
                const newTab = window.open(currentProxyUrl, "_blank");
                if (!newTab) {
                    showToast("Your browser blocked the new tab. Allow pop-ups and try again.", "error");
                } else {
                    newTab.opener = null;
                }
                break;
            }
            case "fullscreen":
                if (document.fullscreenElement) await document.exitFullscreen();
                else await elements.proxyView.requestFullscreen();
                break;
            default:
                console.warn("[Willow] Unknown toolbar action:", action);
        }
    } catch (error) {
        console.error(`[Willow] Toolbar action "${action}" failed.`, error);
        showToast(`Could not ${action.replace("-", " ")}: ${error.message}`, "error");
    }
}

function attachFrameNavigationListeners() {
    try {
        const frameWindow = elements.proxyFrame.contentWindow;
        const frameDocument = elements.proxyFrame.contentDocument;
        if (frameDocument === observedFrameWindow) return;
        observedFrameWindow = frameDocument;
        frameWindow.addEventListener("popstate", () => updateProxyLocation(getFrameTargetUrl()));
        frameWindow.addEventListener("hashchange", () => updateProxyLocation(getFrameTargetUrl()));
    } catch (error) {
        console.warn("[Willow] Could not observe proxy frame navigation.", error);
    }
}

elements.searchForm.addEventListener("submit", handleSearchSubmit);
elements.addressForm.addEventListener("submit", handleAddressSubmit);
elements.themeButton.addEventListener("click", toggleTheme);
elements.developerModeToggle.addEventListener("click", () => {
    setDeveloperMode(!developerMode);
});
elements.developerModeToolbar.addEventListener("click", () => {
    setDeveloperMode(!developerMode);
});
elements.developerConsoleCollapse.addEventListener("click", () => {
    setConsoleCollapsed(elements.developerConsole.dataset.collapsed !== "true");
});
elements.copyConsoleLogs.addEventListener("click", copyConsoleLogs);
elements.clearConsoleLogs.addEventListener("click", clearConsoleLogs);
for (const button of elements.developerConsoleFilters) {
    button.addEventListener("click", () => setConsoleFilter(button.dataset.consoleFilter));
}
elements.proxyEngineSelect.addEventListener("change", () => {
    setProxyEngine(elements.proxyEngineSelect.value);
});
elements.proxyEngineSelectToolbar.addEventListener("change", () => {
    setProxyEngine(elements.proxyEngineSelectToolbar.value);
});
elements.clearHistory.addEventListener("click", () => {
    if (!writeStorage(STORAGE.recents, [])) return;
    renderRecents();
    showToast("Recent sites cleared.");
});

document.addEventListener("click", (event) => {
    const launch = event.target.closest("[data-launch]");
    if (launch) {
        let targetUrl;
        try {
            targetUrl = normalizeTarget(launch.dataset.launch, "duckduckgo");
        } catch (error) {
            showToast(error.message, "error");
            return;
        }
        openTarget(targetUrl);
        return;
    }

    const open = event.target.closest("[data-open-url]");
    if (open) {
        openTarget(open.dataset.openUrl);
        return;
    }

    const removeFavorite = event.target.closest("[data-remove-favorite]");
    if (removeFavorite) {
        const favorites = getFavorites().filter((entry) => entry.url !== removeFavorite.dataset.removeFavorite);
        if (!writeStorage(STORAGE.favorites, favorites)) return;
        renderFavorites();
        showToast("Favorite removed.");
        return;
    }

    const action = event.target.closest("[data-action]");
    if (action) handleToolbarAction(action.dataset.action);
});

elements.proxyFrame.addEventListener("load", () => {
    if (elements.proxyView.hidden) return;
    attachFrameNavigationListeners();
    const loadedTarget = getFrameTargetUrl();
    if (loadedTarget) updateProxyLocation(loadedTarget);
    setFrameLoading(false, "Page ready.");
    elements.frameError.hidden = true;
});

elements.proxyFrame.addEventListener("error", () => {
    showFrameError("The browser could not load this page. Check the URL or choose another transport.");
});

document.addEventListener("keydown", (event) => {
    const isTyping = event.target instanceof HTMLElement
        && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
    const hasBrowserShortcut = event.ctrlKey || event.metaKey;
    if (hasBrowserShortcut && event.key.toLowerCase() === "l" && !elements.proxyView.hidden) {
        event.preventDefault();
        elements.addressInput.focus();
        elements.addressInput.select();
    } else if ((event.key === "/" && !isTyping) || (hasBrowserShortcut && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        if (!elements.proxyView.hidden) closeProxy();
        elements.searchInput.focus();
        elements.searchInput.select();
    } else if (event.key === "Escape" && !elements.proxyView.hidden && !document.fullscreenElement) {
        closeProxy();
    }
});

window.addEventListener("error", (event) => {
    if (event.target && event.target !== window) {
        console.error("[Willow] Resource failed to load", event.target.src || event.target.href || event.target);
    }
}, true);

window.addEventListener("unhandledrejection", (event) => {
    console.error("[Willow] Unhandled promise rejection", event.reason);
});

restoreTheme();
renderFavorites();
renderRecents();
renderResumeButton();

try {
    connection = new BareMux.BareMuxConnection("/baremux/worker.js");
} catch (error) {
    console.error("[Willow proxy] Transport library failed to initialize.", error);
    setConnectionState("error", "Connection issue", "Proxy transport library failed to load.");
}

elements.transportSelect.value = "epoxy";
elements.proxyTransportSelect.value = "epoxy";
const storedEngine = readStorage(STORAGE.engine, "scramjet");
elements.proxyEngineSelect.value = storedEngine === "ultraviolet" ? "ultraviolet" : "scramjet";
elements.proxyEngineSelectToolbar.value = elements.proxyEngineSelect.value;
activeProxyEngine = selectedProxyEngine();
elements.scramjetTransportSelect.value = "libcurl";
elements.scramjetTransportSelectToolbar.value = "libcurl";
updateTransportControls(activeProxyEngine);
developerMode = readStorage(STORAGE.developerMode, "false") === "true";
installDiagnosticInstrumentation();
setDeveloperMode(developerMode);
scramjetControllerReady = initializeScramjet();
scramjetControllerReady.then(() => {
    console.info("[Willow proxy] Scramjet controller is ready.");
}).catch((error) => {
    scramjetSetupError = error;
    console.error("[Willow proxy] Scramjet setup failed.", error);
    if (selectedProxyEngine() === "scramjet") {
        setSearchMessage("Scramjet is unavailable. Select Ultraviolet as a fallback.", "error");
    }
});
configureTransport();