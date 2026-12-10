import { describe, expect, it } from "vitest";
import { isCorrection } from "../src/corrections.js";

describe("isCorrection", () => {
  it("reads short prompts that open with or carry an objection as corrections", () => {
    for (const p of [
      "no, use rg not grep",
      "No. Keep master.",
      "Nope, the other file.",
      "not that one",
      "that's not what the spec says",
      "don't touch the generated files",
      "Do not run prettier here",
      "stop, revert that",
      "wrong file",
      "wait this is for R2 not the global account",
      "undo the rename",
      "you didn't run the tests",
      "why did you change the port?",
      "I said master, not main",
      "again: single quotes",
      "instead, put it in src/",
      "dude it looks the same",
      "ok, it is still shifting to the left when I switch to login",
      "it did not prompt me",
      "ummm, it should be at meshpoint.dev",
      "there is no mfa, I use a passkey",
      "I do not like the popup placement",
      "I never approved a design direction",
      "did you accidentally open console.meshpoint.dev?",
      "that is not what I asked for",
    ]) {
      expect(isCorrection(p), p).toBe(true);
    }
  });

  it("leaves tasks, approvals, questions and harness text alone", () => {
    for (const p of [
      "go ahead",
      "what next",
      "ok lets do it",
      "no problem, continue",
      "yes build the cli version, conventions only",
      "status?",
      "where do I find the client id",
      "stop caveman",
      "/compact",
      "<system-reminder>ignore</system-reminder>",
      "[Image #1]",
      "Stop hook feedback: Meshpoint checkpoint due (20 replies since the last one). Run the meshpoint skill now, then continue.",
      "Your response above was stopped by a safety classifier — this is not a tool or API error.",
      `no ${"x".repeat(400)}`,
      "",
    ]) {
      expect(isCorrection(p), p).toBe(false);
    }
  });
});
