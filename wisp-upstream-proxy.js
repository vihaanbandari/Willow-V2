import net from "node:net";
import dns from "node:dns";
import dnsPromises from "node:dns/promises";
import dgram from "node:dgram";
import { EventEmitter } from "node:events";
import { domainToASCII } from "node:url";

const handshakeTimeoutMs = 10_000;

const privateRanges = new net.BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
    ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]]) {
    privateRanges.addSubnet(address, bits, "ipv4");
}
for (const [address, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10]]) {
    privateRanges.addSubnet(address, bits, "ipv6");
}

export function isPrivateHost(host) {
    const name = host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
    const version = net.isIP(name);
    if (version) return privateRanges.check(name, `ipv${version}`);
    return name === "localhost" || name.endsWith(".localhost");
}

function publicLookup(hostname, options, callback) {
    dns.lookup(hostname, options, (error, address, family) => {
        const found = Array.isArray(address) ? address : [{ address }];
        if (!error && found.some((entry) => isPrivateHost(entry.address))) {
            error = new Error("Private addresses are blocked.");
        }
        callback(error, address, family);
    });
}
const blockedDestinationDomains = [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "google-analytics.com",
    "sentry.io",
    "intercom.io",
    "datadoghq.com"
];

export function isBlockedDestination(host) {
    const normalizedHost = domainToASCII(
        host.replace(/^\[|\]$/g, "").replace(/\.$/, "")
    ).toLowerCase();
    if (!normalizedHost) return false;

    return blockedDestinationDomains.some(
        (domain) => normalizedHost === domain || normalizedHost.endsWith(`.${domain}`)
    );
}

export function configureWispUpstreamProxy(value) {
    let proxyUrl = null;
    let proxyHost;
    let proxyPort;
    if (value) {
        try {
            proxyUrl = new URL(value);
        } catch (error) {
            throw new Error("PROXY_URL must be a valid socks5h:// URL.", { cause: error });
        }

        if (
            proxyUrl.protocol !== "socks5h:"
            || !proxyUrl.hostname
            || !proxyUrl.port
            || proxyUrl.username
            || proxyUrl.password
            || (proxyUrl.pathname !== "" && proxyUrl.pathname !== "/")
            || proxyUrl.search
            || proxyUrl.hash
        ) {
            throw new Error("PROXY_URL must be an unauthenticated socks5h://host:port URL.");
        }

        proxyPort = Number(proxyUrl.port);
        if (!Number.isInteger(proxyPort) || proxyPort < 1 || proxyPort > 65535) {
            throw new RangeError("PROXY_URL must include a valid port from 1 to 65535.");
        }

        proxyHost = proxyUrl.hostname.replace(/^\[|\]$/g, "");
        if (!net.isIP(proxyHost)) {
            throw new Error("PROXY_URL must use an IP address so resolving the proxy cannot bypass it.");
        }
    }

    const NativeSocket = net.Socket;
    class Socks5hSocket extends NativeSocket {
        connect(...args) {
            const [targetPort, targetHost, connectListener] = args;
            if (!proxyUrl) {
                if (
                    typeof targetPort === "number"
                    && typeof targetHost === "string"
                ) {
                    if (isBlockedDestination(targetHost) || isPrivateHost(targetHost)) {
                        process.nextTick(() => this.destroy());
                        return this;
                    }
                    const options = { port: targetPort, host: targetHost, lookup: publicLookup };
                    return NativeSocket.prototype.connect.apply(this,
                        typeof connectListener === "function" ? [options, connectListener] : [options]);
                }
                return NativeSocket.prototype.connect.apply(this, args);
            }

            if (typeof connectListener === "function") {
                this.once("connect", connectListener);
            }
            if (
                !Number.isInteger(targetPort)
                || targetPort < 1
                || targetPort > 65535
                || typeof targetHost !== "string"
                || !targetHost
            ) {
                process.nextTick(() => {
                    EventEmitter.prototype.emit.call(
                        this,
                        "error",
                        new TypeError("Wisp proxy mode requires a TCP hostname and port.")
                    );
                    this.destroy();
                });
                return this;
            }
            if (isBlockedDestination(targetHost)) {
                process.nextTick(() => this.destroy());
                return this;
            }

            const upstream = new NativeSocket();
            this.upstreamSocket = upstream;
            this.tunnelReady = false;
            this.pendingWrites = [];
            let state = "greeting";
            let handshakeData = Buffer.alloc(0);
            const timeout = setTimeout(() => fail("SOCKS5 proxy handshake timed out."), handshakeTimeoutMs);
            timeout.unref?.();

            const fail = (message) => {
                if (state === "ready") {
                    EventEmitter.prototype.emit.call(this, "error", new Error(message));
                    this.destroy();
                    return;
                }
                if (state === "failed") return;
                state = "failed";
                clearTimeout(timeout);
                upstream.destroy();
                EventEmitter.prototype.emit.call(this, "error", new Error(message));
                this.destroy();
            };
            const finishHandshake = (extraData) => {
                state = "ready";
                this.tunnelReady = true;
                clearTimeout(timeout);
                for (const args of this.pendingWrites.splice(0)) upstream.write(...args);
                EventEmitter.prototype.emit.call(this, "connect");
                if (extraData.length) EventEmitter.prototype.emit.call(this, "data", extraData);
            };
            const onProxyData = (chunk) => {
                if (state === "ready") {
                    EventEmitter.prototype.emit.call(this, "data", chunk);
                    return;
                }

                handshakeData = Buffer.concat([handshakeData, chunk]);
                if (handshakeData.length > 512) {
                    fail("SOCKS5 proxy sent an oversized handshake response.");
                    return;
                }

                if (state === "greeting") {
                    if (handshakeData.length < 2) return;
                    const version = handshakeData[0];
                    const method = handshakeData[1];
                    handshakeData = handshakeData.subarray(2);
                    if (version !== 5 || method !== 0) {
                        fail("SOCKS5 proxy must accept unauthenticated connections.");
                        return;
                    }

                    state = "reply";
                    let request;
                    try {
                        request = encodeConnectRequest(targetHost, targetPort);
                    } catch (error) {
                        fail(`Invalid Wisp destination: ${error.message}`);
                        return;
                    }
                    upstream.write(request, (error) => {
                        if (error) fail(`SOCKS5 handshake write failed: ${error.message}`);
                    });
                }

                if (state !== "reply" || handshakeData.length < 4) return;
                if (handshakeData[0] !== 5 || handshakeData[2] !== 0) {
                    fail("SOCKS5 proxy returned an invalid response.");
                    return;
                }
                if (handshakeData[1] !== 0) {
                    fail(`SOCKS5 proxy rejected the connection (status ${handshakeData[1]}).`);
                    return;
                }

                let replyLength;
                switch (handshakeData[3]) {
                    case 1:
                        replyLength = 10;
                        break;
                    case 4:
                        replyLength = 22;
                        break;
                    case 3:
                        if (handshakeData.length < 5) return;
                        replyLength = 7 + handshakeData[4];
                        break;
                    default:
                        fail("SOCKS5 proxy returned an unknown address type.");
                        return;
                }
                if (handshakeData.length < replyLength) return;
                finishHandshake(handshakeData.subarray(replyLength));
            };

            upstream.on("connect", () => {
                upstream.write(Buffer.from([5, 1, 0]), (error) => {
                    if (error) fail(`SOCKS5 greeting write failed: ${error.message}`);
                });
            });
            upstream.on("data", onProxyData);
            upstream.on("error", (error) => fail(`SOCKS5 proxy connection failed: ${error.message}`));
            upstream.on("close", () => {
                if (!this.destroyed) NativeSocket.prototype.destroy.call(this);
            });
            upstream.connect(proxyPort, proxyHost);
            return this;
        }

        write(chunk, encoding, callback) {
            if (!this.upstreamSocket) {
                return NativeSocket.prototype.write.call(this, chunk, encoding, callback);
            }
            const callbackFn = typeof encoding === "function" ? encoding : callback;
            // Hold data (such as the TLS ClientHello) until the tunnel is open.
            if (!this.tunnelReady && this.upstreamSocket && !this.destroyed) {
                this.pendingWrites.push([chunk, encoding, callback]);
                return true;
            }
            if (!this.tunnelReady || !this.upstreamSocket) {
                if (callbackFn) {
                    process.nextTick(
                        callbackFn,
                        new Error("Cannot write before the SOCKS5 tunnel is ready.")
                    );
                }
                return false;
            }
            return this.upstreamSocket.write(chunk, encoding, callback);
        }

        destroy(error) {
            if (this.upstreamSocket && !this.upstreamSocket.destroyed) {
                this.upstreamSocket.destroy();
            }
            return NativeSocket.prototype.destroy.call(this, error);
        }
    }

    // Node also calls net.Socket without `new` (for stdout), which a class rejects.
    function PatchedSocket(options) {
        if (!new.target) return NativeSocket.call(this, options);
        return Reflect.construct(Socks5hSocket, [options], new.target);
    }
    PatchedSocket.prototype = Socks5hSocket.prototype;
    Object.setPrototypeOf(PatchedSocket, NativeSocket);
    net.Socket = PatchedSocket;

    {
        dnsPromises.resolve = () => Promise.reject(
            new Error("Wisp UDP DNS is disabled while PROXY_URL is set.")
        );
        dgram.Socket.prototype.send = function (...args) {
            const callback = args.at(-1);
            const error = new Error(
                "Wisp UDP is disabled while PROXY_URL is set; SOCKS5 UDP is not configured."
            );
            if (typeof callback === "function") {
                process.nextTick(callback, error);
                return this;
            }
            throw error;
        };
    }

    return proxyUrl ? `${proxyUrl.protocol}//${proxyUrl.host}` : null;
}

function encodeConnectRequest(host, port) {
    const normalizedHost = host.replace(/^\[|\]$/g, "");
    const ipVersion = net.isIP(normalizedHost);
    let addressType;
    let address;

    if (ipVersion === 4) {
        addressType = 1;
        address = Buffer.from(normalizedHost.split(".").map(Number));
    } else if (ipVersion === 6) {
        addressType = 4;
        address = encodeIPv6(normalizedHost);
    } else {
        const asciiHost = domainToASCII(normalizedHost);
        address = Buffer.from(asciiHost, "ascii");
        if (!asciiHost || address.length > 255) {
            throw new Error("hostname is invalid or too long for SOCKS5.");
        }
        addressType = 3;
        address = Buffer.concat([Buffer.from([address.length]), address]);
    }

    return Buffer.concat([
        Buffer.from([5, 1, 0, addressType]),
        address,
        Buffer.from([port >> 8, port & 0xff])
    ]);
}

function encodeIPv6(address) {
    const halves = address.toLowerCase().split("::");
    const parseHalf = (part) => {
        if (!part) return [];
        const groups = part.split(":");
        if (groups.at(-1).includes(".")) {
            const ipv4 = groups.pop().split(".").map(Number);
            groups.push(
                ((ipv4[0] << 8) | ipv4[1]).toString(16),
                ((ipv4[2] << 8) | ipv4[3]).toString(16)
            );
        }
        return groups.map((group) => Number.parseInt(group, 16));
    };

    const left = parseHalf(halves[0]);
    const right = halves.length === 2 ? parseHalf(halves[1]) : [];
    const missingGroups = 8 - left.length - right.length;
    if (missingGroups < 0 || (halves.length === 1 && missingGroups !== 0)) {
        throw new Error("IPv6 destination is invalid.");
    }
    const groups = [...left, ...Array(missingGroups).fill(0), ...right];
    return Buffer.from(groups.flatMap((group) => [group >> 8, group & 0xff]));
}
