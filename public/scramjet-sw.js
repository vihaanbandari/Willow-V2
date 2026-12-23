importScripts("/stream-transfer-compat.js");
importScripts("/scramjet/controller/controller.sw.js");

function reportScramjetError(error, requestUrl = "") {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error("[Willow Scramjet SW] Request routing failed", requestUrl, error);
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
            client.postMessage({
                type: "willow-scramjet-error",
                message,
                requestUrl
            });
        }
    }).catch((clientError) => {
        console.error("[Willow Scramjet SW] Could not publish routing error", clientError);
    });
}

const adDomains = [
    "doubleclick.net", "googlesyndication.com", "googleadservices.com",
    "google-analytics.com", "adservice.google.com", "amazon-adsystem.com",
    "adnxs.com", "taboola.com", "outbrain.com", "criteo.com", "scorecardresearch.com"
];

function isAdRequest(requestUrl) {
    try {
        const { pathname } = new URL(requestUrl);
        if (!pathname.startsWith("/~/sj/")) return false;
        const host = new URL(decodeURIComponent(pathname.split("/")[5])).hostname;
        return adDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
    } catch {
        return false;
    }
}

self.addEventListener("fetch", (event) => {
    try {
        if (isAdRequest(event.request.url)) {
            event.respondWith(new Response(null, { status: 204 }));
            return;
        }
        const { pathname } = new URL(event.request.url);
        if (event.request.destination === "document" && pathname.startsWith("/~/sj/")) {
            const target = pathname.split("/").slice(5).join("/");
            event.respondWith(Response.redirect(`${self.location.origin}/#go=${target}`, 302));
            return;
        }
        if ($scramjetController.shouldRoute(event)) {
            event.respondWith($scramjetController.route(event).catch((error) => {
                reportScramjetError(error, event.request.url);
                throw error;
            }));
        }
    } catch (error) {
        reportScramjetError(error, event.request.url);
        throw error;
    }
});
