/*
 * browser-extension/test/background.test.ts
 *
 * Drives the real background.ts through its chrome.runtime.onMessage
 * listener. Only the browser boundary is stubbed: chrome.storage,
 * chrome.runtime and fetch. Run with `npm test` (node --test; Node 22.18+
 * runs the TypeScript directly).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

type Listener = (msg: unknown, sender: unknown,
                 sendResponse: (r: unknown) => void) => boolean;

let listener: Listener | null = null;
let stored: Record<string, unknown> = {};
const requests: Array<Record<string, unknown>> = [];

(globalThis as Record<string, unknown>).chrome = {
    storage: { local: {
        get: async (defaults: Record<string, unknown>) =>
            ({ ...defaults, ...stored }),
    } },
    runtime: {
        onMessage: { addListener: (l: Listener) => { listener = l; } },
        onSuspend: { addListener: () => { /* unused */ } },
        sendMessage: async () => undefined,
    },
};

(globalThis as Record<string, unknown>).fetch =
    async (_url: string, init: { body: string }) => {
        requests.push(JSON.parse(init.body));
        return { ok: false, status: 503, body: null };
    };

console.log = () => { /* silence the worker's ready line */ };
await import("../src/background.ts");

async function generate(msg: Record<string, unknown>):
        Promise<Record<string, unknown>> {
    const before = requests.length;
    assert.ok(listener !== null, "background registered no listener");
    listener!(msg, {}, () => { /* ignored */ });
    for (let i = 0; i < 50 && requests.length === before; i++) {
        await new Promise((r) => setTimeout(r, 1));
    }
    assert.equal(requests.length, before + 1, "no request was sent");
    return requests[requests.length - 1];
}

test("max_tokens comes from the saved maxTokens setting (#72)", async () => {
    stored = { maxTokens: 512 };
    const body = await generate({ kind: "generate", prompt: "hi" });
    assert.equal(body.max_tokens, 512);
});

test("a maxTokens in the message does not override the setting", async () => {
    stored = { maxTokens: 512 };
    const body = await generate(
        { kind: "generate", prompt: "hi", maxTokens: 256 });
    assert.equal(body.max_tokens, 512);
});

test("max_tokens defaults to 256 when nothing is saved", async () => {
    stored = {};
    const body = await generate({ kind: "generate", prompt: "hi" });
    assert.equal(body.max_tokens, 256);
});
