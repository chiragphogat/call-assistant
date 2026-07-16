// Scripted stand-in for claude.js — no API calls, no cost.
// Lets you test the Twilio call flow end-to-end before spending on the
// Anthropic API. Swap back to claude.js once you've added credits.

/**
 * Fixed parser: expects commands in the exact form
 *   "call <name> and tell them/him/her <message>"
 * Good enough for testing; real parsing needs Claude (see claude.js).
 */
function parseCommand(commandText) {
  const match = commandText.match(
    /call\s+(\w+)\s+and\s+tell\s+(?:him|her|them)\s+(?:that\s+)?(.+)/i
  );
  if (!match) {
    throw new Error(
      "Scripted mode only understands: 'call <name> and tell him/her/them <message>'"
    );
  }
  return { contactName: match[1], message: match[2].trim() };
}

/**
 * Fixed conversation script:
 * Turn 0: greet + deliver message, then wait for a reply
 * Turn 1+: acknowledge whatever they said, then hang up
 */
function nextConversationTurn({ goal, history, calleeName }) {
  const turnIndex = history.filter((h) => h.role === "assistant").length;

  if (turnIndex === 0) {
    return {
      reply: `नमस्ते, मैं आपको मेरे यूज़र की तरफ़ से कॉल कर रहा हूँ। ${goal}. क्या आपने यह सुन लिया?`,
      shouldHangUp: false,
    };
  }

  // Second assistant turn: acknowledge and end.
  return {
    reply: "ठीक है, धन्यवाद। नमस्ते।",
    shouldHangUp: true,
  };
}

/**
 * Fixed summary: just states what was scripted to happen, no AI call.
 */
function summarizeCall({ calleeName, goal, transcript }) {
  const theirReplies = transcript
    .filter((t) => t.role === "user")
    .map((t) => t.content)
    .join(" | ");
  return `(Scripted mode) Called ${calleeName} and delivered: "${goal}". They said: ${
    theirReplies || "(no response captured)"
  }`;
}

module.exports = { parseCommand, nextConversationTurn, summarizeCall };
