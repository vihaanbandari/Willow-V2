(() => {
    const nativePostMessage = MessagePort.prototype.postMessage;

    function replaceStreams(value, replacements, visited = new WeakSet()) {
        if (replacements.has(value)) return replacements.get(value);
        if (!value || typeof value !== "object" || visited.has(value)) return value;
        visited.add(value);

        for (const key of Object.keys(value)) {
            const child = value[key];
            if (replacements.has(child)) {
                value[key] = replacements.get(child);
            } else {
                replaceStreams(child, replacements, visited);
            }
        }
        return value;
    }

    MessagePort.prototype.postMessage = function (message, transferOrOptions) {
        try {
            return nativePostMessage.call(this, message, transferOrOptions);
        } catch (error) {
            if (error?.name !== "DataCloneError" || typeof ReadableStream === "undefined") {
                throw error;
            }

            const transferList = Array.isArray(transferOrOptions)
                ? transferOrOptions
                : transferOrOptions?.transfer;
            const streams = transferList?.filter((item) => item instanceof ReadableStream) || [];
            if (!streams.length) throw error;

            void Promise.all(
                streams.map(async (stream) => [stream, await new Response(stream).arrayBuffer()])
            ).then((entries) => {
                const replacements = new Map(entries);
                replaceStreams(message, replacements);
                const transfers = transferList.map((item) => replacements.get(item) || item);
                if (Array.isArray(transferOrOptions)) {
                    nativePostMessage.call(this, message, transfers);
                } else {
                    nativePostMessage.call(this, message, {
                        ...transferOrOptions,
                        transfer: transfers
                    });
                }
                console.warn("[Willow] Buffered a response because this browser could not transfer a stream.");
            }).catch((fallbackError) => {
                console.error("[Willow] Could not send a buffered stream response.", fallbackError);
            });
        }
    };
})();
