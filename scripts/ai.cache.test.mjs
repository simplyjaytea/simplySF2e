// Anthropic on OpenRouter caches the system prompt. Everyone else gets a string.
import assert from "node:assert/strict";
import { anthropicOnOpenRouter, chatCompletionMessages } from "./ai.mjs";

assert.equal(anthropicOnOpenRouter("https://openrouter.ai/api/v1", "anthropic/claude-sonnet-5"), true);
assert.equal(anthropicOnOpenRouter("https://openrouter.ai/api/v1", "openai/gpt-5.4-mini"), false);
assert.equal(anthropicOnOpenRouter("https://api.deepseek.com/v1", "anthropic/claude-sonnet-5"), false);

const plain = chatCompletionMessages({ system: "rules", user: "brief" });
assert.equal(plain[0].content, "rules");
assert.equal(plain[1].content, "brief");

const cached = chatCompletionMessages({ system: "rules", user: "brief", cache: true });
assert.deepEqual(cached[0].content, [
  { type: "text", text: "rules", cache_control: { type: "ephemeral" } }
]);
assert.equal(chatCompletionMessages({ system: "rules", user: "brief", developer: true })[0].role, "developer");

console.log("ai.cache.test.mjs: ok");
