import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import {
    configureWispUpstreamProxy,
    isBlockedDestination
} from "../wisp-upstream-proxy.js";

test("blocks tracker domains and their subdomains", () => {
    for (const host of [
        "doubleclick.net",
        "ad.doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "metrics.google-analytics.com",
        "SENTRY.IO.",
        "events.intercom.io",
        "api.datadoghq.com"
    ]) {
        assert.equal(isBlockedDestination(host), true, `${host} should be blocked`);
    }
});

test("does not block unrelated or lookalike domains", () => {
    for (const host of [
        "google.com",
        "notdoubleclick.net",
        "intercom.io.example.com",
        "example.org",
        "127.0.0.1"
    ]) {
        assert.equal(isBlockedDestination(host), false, `${host} should be allowed`);
    }
});

test("blocks tracker connections even without an upstream proxy", async () => {
    assert.equal(configureWispUpstreamProxy(undefined), null);
    const socket = new net.Socket();
    const closed = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("blocked socket did not close")), 1000);
        socket.once("close", () => {
            clearTimeout(timeout);
            resolve();
        });
        socket.once("error", reject);
    });

    socket.connect(443, "stats.google-analytics.com");
    await closed;
    assert.equal(socket.destroyed, true);
});
