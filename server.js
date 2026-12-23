import wisp from "wisp-server-node"
import { createBareServer } from "@tomphttp/bare-server-node"
import { uvPath } from "@titaniumnetwork-dev/ultraviolet"
import { bareModulePath } from "@mercuryworkshop/bare-as-module3"
import { baremuxPath } from "@mercuryworkshop/bare-mux/node"
import { scramjetPath } from "@mercuryworkshop/scramjet/path"
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path"
import express from "express";
import { addWillowTools } from "./willow-tools.js";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { configureWispUpstreamProxy } from "./wisp-upstream-proxy.js";

const bare = createBareServer("/bare/")
const upstreamProxy = configureWispUpstreamProxy(process.env.PROXY_URL);
if (upstreamProxy) console.log(`Wisp upstream proxy: ${upstreamProxy}`);
const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const packageDistPath = (name) => join(dirname(require.resolve(name)), "..", "dist");
const baremuxEpoxyPath = packageDistPath("@mercuryworkshop/epoxy-transport-baremux");
const epoxyTlsPath = dirname(
    fileURLToPath(import.meta.resolve("@mercuryworkshop/epoxy-tls"))
);
const libcurlPath = packageDistPath("@mercuryworkshop/libcurl-transport");
const scramjetUtilsPath = packageDistPath("@mercuryworkshop/scramjet-utils");
const app = express();
const publicPath = join(__dirname, "public");

app.use((req, res, next) => {
    if (req.path === "/scramjet-sw.js") {
        res.setHeader("Service-Worker-Allowed", "/");
    }

    const isDocument = req.path === "/" || req.path.endsWith(".html");
    const isWorker = /(?:^|[-/.])(?:sw|worker)(?:[-.]|$)/i.test(req.path);
    if (isDocument || isWorker) {
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    }
    next();
});

addWillowTools(app);
app.use(express.static(publicPath));
app.use("/uv/", express.static(uvPath));
app.use("/epoxy/", express.static(baremuxEpoxyPath));
app.use("/baremux/", express.static(baremuxPath));
app.use("/baremod/", express.static(bareModulePath));
app.get("/epoxy/epoxy.wasm", (req, res, next) => res.sendFile(join(epoxyTlsPath, "epoxy.wasm"), next));
app.use("/scramjet/controller/", express.static(controllerPath));
app.use("/scramjet/libcurl/", express.static(libcurlPath));
app.use("/scramjet/utils/", express.static(scramjetUtilsPath));
app.use("/scramjet/", express.static(scramjetPath));

app.use((req, res) => {
    // A proxy link opened as its own tab: send it back through Willow.
    const lost = req.path.match(/^\/~\/sj\/[^/]+\/[^/]+\/(.+)$/);
    if (lost && req.headers["sec-fetch-dest"] === "document") {
        return res.redirect(302, `/#go=${lost[1]}`);
    }
    res.status(404);
    res.sendFile(join(publicPath, "404.html"));
});

const server = createServer();

server.on("request", (req, res) => {
    if (bare.shouldRoute(req)) {
        if (upstreamProxy) {
            res.statusCode = 503;
            res.end("Bare transport is disabled while PROXY_URL is configured.");
        } else {
            res.writeHead(404).end();
        }
    } else {
        app(req, res);
    }
});

server.on("upgrade", (req, socket, head) => {
    if (req.url.endsWith("/wisp/")) {
        wisp.routeRequest(req, socket, head);
    } else if (bare.shouldRoute(req)) {
        if (upstreamProxy) {
            socket.end();
        } else {
            socket.end();
        }
    } else {
        socket.end();
    }
});

const port = process.env.PORT ? Number(process.env.PORT) : 8080;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`Invalid PORT value: ${process.env.PORT}`);
}

server.on("listening", () => {
    const address = server.address();
    console.log("Listening on:");
    console.log(`\thttp://localhost:${address.port}`);
    console.log(
        `\thttp://${
            address.family === "IPv6" ? `[${address.address}]` : address.address
        }:${address.port}`
    );
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
    console.log("SIGTERM signal received: closing HTTP server");
    server.close();
    bare.close();
    process.exit(0);
}

server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE"
        ? `Port ${port} is already in use. Stop the other server first.`
        : error);
    process.exit(1);
});
// A dropped connection or failed request shouldn't take the server down.
server.on("connection", (socket) => socket.on("error", () => {}));
process.on("unhandledRejection", (error) => console.error("Unhandled rejection:", error));

server.listen({
    port,
});
