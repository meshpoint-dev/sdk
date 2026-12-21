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
      "stop",
      "stop doing that, I said the other file",
      "bro it is STILL loading on my phone",
      "still nested, try the later build",
      "where can I find #2? 3. should be 4. singular not plural",
      "the dropdown looks bad and we should be theming all menus with the ui kit",
      "go ahead, include the account layout, and re-work the draft, it should be more concise, it is very sloppy",
      "no I did not change it recently, the old secret has always been the same",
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
      // Measured false positives, 2026-12-21: tasks and questions that carry a pattern word.
      "stop the typesense container",
      "need to make a plan to move the market date (they had to cancel because of weather) to the following week and all the reservations with it",
      "Lets talk thru next steps on the email migration, what do we still need to do there? is there a task for it",
      "We need to assess and determine why the filter is still working on the home network for ios devices",
      "quick fix another issue in prod while I test this: weekend dates should not be available for reservation yet",
      "is pr #23 still needed",
      "it is the intended grace period end, is it still desirable to have these continually failing? do not change anything",
      "it accidentally locked, is the backup interrupted or continuing",
      "I kind of feel like we should have gone with a framework? grill me",
    ]) {
      expect(isCorrection(p), p).toBe(false);
    }
  });
});
