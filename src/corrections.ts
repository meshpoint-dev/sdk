// A correction is a user prompt that tells the agent it got the last reply wrong. Detection is a
// small pattern set over the opening of short prompts: corrections are typed fast, start with the
// objection, and stay short. Long prompts and prompts that only mention a pattern word later are
// not corrections. The CLI runs this at every Stop for the checkpoint nudge; the platform runs it
// over captured turns to mark sessions and to find corrections that repeat across people.

// A prompt longer than this is a task, not a correction.
export const CORRECTION_PROMPT_CHARS = 400;

// Openers run against the start of the prompt once leading punctuation and interjections ("ok",
// "dude", "hmm") are gone. A prompt that opens with the objection is a correction.
const OPENERS = [
  /^(?:no|nope|nah)\b(?!\s+(?:problem|worries|rush|need|idea))/i,
  /^not\s+(?:that|this|there|like|what|the)\b/i,
  /^(?:that|this|it)(?:'s| is| was|s)\s+(?:not|wrong|incorrect|broken|the wrong)\b/i,
  /^(?:don't|do not|dont|never)\b/i,
  // "stop" alone or aimed at what the agent is doing; "stop the container" is a command, not a correction.
  /^stop(?:\s*$|\s*[,.!:]|\s+(?:that|this|it|doing|making|using|trying|adding|changing|being|writing|editing|running|with)\b)/i,
  /^(?:wrong|incorrect|wait)\b/i,
  /^(?:undo|revert|roll ?back|put (?:it|that) back)\b/i,
  /^(?:you|u)\s+(?:didn't|did not|didnt|ignored|missed|skipped|broke|forgot|changed|removed|deleted|just)\b/i,
  /^why (?:did|didn't|are|is|would|does|was) (?:you|it|that|this|there)\b/i,
  /^i (?:said|told you|asked|meant|wanted|did not ask|didn't ask|never)\b/i,
  /^(?:again|still)\b/i,
  /^(?:instead|rather)\b/i,
];

// These name a wrong result or a repeated instruction wherever they sit in a short prompt.
const ANYWHERE = [
  /\b(?:it|that|this|they|its|it's)\s+(?:is\s+|was\s+|are\s+)?still\b/i,
  /\bstill\s+(?:not\b|the same\b|\w+(?:ing|ed|s)\b)/i,
  /\b(?:it|that|this|they)\s+(?:did not|didn't|didnt|does not|doesn't|is not|isn't|was not|wasn't|are not|aren't|has not|hasn't|never)\b/i,
  /\bshould (?:be|not|never)\b/i,
  /\bi never\b/i,
  /\bi (?:do not|don't|dont) (?:like|want)\b/i,
  /\blooks? the same\b|\bno different\b|\bnothing changed\b|\bsame (?:error|issue|problem|thing)\b/i,
  /\bthere (?:is|are) no\b/i,
  /\bneeds? to be (?:fixed|changed|renamed|reverted|undone|redone)\b/i,
  /\bwrong\b|\bincorrect\b|\bbroke\b/i,
  /\b(?:undo|revert|roll ?back)\b/i,
  /\byou\b[^.?!]*\baccidentally\b|\baccidentally\b[^.?!]*\byou\b|\bby mistake\b/i,
  /\bwhat (?:do|did) you mean\b|\bwhat did (?:i|you) miss\b/i,
  /\bi (?:said|told you|already (?:said|told|asked))\b/i,
  /\bnot what i (?:asked|meant|wanted|said)\b/i,
  /\b(?:as|like) i (?:said|asked|told you)\b/i,
];

// A prompt that opens as a new task is not a correction however it continues; only an opener
// above overrides this. "We need to find out why it is still failing" assigns work.
const TASK_OPENERS = /^(?:we need to|i need to|need to|lets|let's|can you|could you|please|quick fix|quick question)\b/i;

// "still" inside a question asks about state ("is it still needed?") instead of reporting that a fix
// did not take; the two still patterns above do not count there.
const STILL_ASKED = /\b(?:is|are|was|were|do|does|did|should|can|could|would|will)\s+(?:it|that|this|they|we|i|you|the\s+\w+|pr\s*#?\d*)\s+still\b/i;
const STILL_PATTERNS = new Set(ANYWHERE.filter((re) => re.source.includes("still")));

// User records a harness writes on its own: hook feedback and the notice that a reply was cut.
const HARNESS_TEXT = /^(?:\w+ hook feedback:|your response above was stopped|meshpoint checkpoint due)/i;

const LEAD = /^(?:[\s"'`*_>.,!?:;()-]+|(?:ok(?:ay)?|hmm+|umm+|uh+|dude|bro|hey|well|so|also|and|but|yeah|yes|yep|oh)\b[\s,.!?:;-]*)+/i;

export function isCorrection(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || text.length > CORRECTION_PROMPT_CHARS) return false;
  // Harness and hook text is not a person: slash commands, pasted tags, hook output.
  if (text.startsWith("/") || text.startsWith("<") || text.startsWith("[") || HARNESS_TEXT.test(text)) return false;
  const head = text.replace(LEAD, "");
  if (OPENERS.some((re) => re.test(head))) return true;
  if (TASK_OPENERS.test(head)) return false;
  const stillAsked = STILL_ASKED.test(text);
  return ANYWHERE.some((re) => re.test(text) && !(stillAsked && STILL_PATTERNS.has(re)));
}
