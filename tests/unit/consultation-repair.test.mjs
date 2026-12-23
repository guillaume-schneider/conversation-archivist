import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { loadModule } from "./bundle.mjs";

test("repair reattaches only the chosen answer and survives reopening", async () => {
  const { attachMessage } = await loadModule("views/library/consultation-repair");
  const { save, listConsultations } = await loadModule("data/consultations");
  const answer = { site: "deepseek", state: "failed", markdown: "", reason: "timeout" };
  const sibling = { ...answer, voice: "relay:deepseek~2" };
  const turn = { createdAt: new Date().toISOString(), question: "Avis ?", answers: [answer, sibling] };
  const row = { id: "repair", turns: [turn] };
  const archive = { provider: "deepseek", key: "deepseek:abc", updatedAt: turn.createdAt,
    conversation: { url: "https://chat.deepseek.com/a/chat/s/abc" },
    messages: [{ id: "u", role: "user", text: "Q" }, { id: "a", role: "assistant", markdown: "**Avis**" }] };
  await save(row);
  await assert.rejects(attachMessage(row, turn, answer, archive, "u"));
  await attachMessage(row, turn, answer, archive, "a");
  const stored = (await listConsultations()).find(each => each.id === row.id).turns[0].answers;
  assert.equal(stored[0].source.messageId, "a");
  assert.equal(stored[0].state, "saved");
  assert.equal(stored[0].markdown, "**Avis**");
  assert.equal(stored[0].reason, undefined);
  assert.deepEqual(stored[1], sibling);
});
