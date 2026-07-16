const Anthropic = require("@anthropic-ai/sdk");

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = "claude-sonnet-4-6"; // adjust to whichever model string you have access to

/**
 * Parse a natural-language command like:
 *   "call chirag and tell him I am coming in 5 minutes"
 * into { contactName, message }
 */
async function parseCommand(commandText) {
  const resp = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 200,
    system:
      "You extract structured call instructions from a user's spoken command. " +
      "Respond ONLY with JSON, no markdown fences, no preamble. " +
      'Schema: {"contactName": string, "message": string}. ' +
      "contactName is who to call. message is what to tell them, rephrased as a " +
      "clear first-person statement the caller (an assistant calling on the user's behalf) can relay.",
    messages: [{ role: "user", content: commandText }],
  });
  const raw = resp.content.find((b) => b.type === "text")?.text || "{}";
  return JSON.parse(raw.trim());
}

/**
 * Drive one turn of the live phone conversation.
 * `history` is an array of {role: 'assistant'|'user', content: string} for this call.
 * `goal` is the message that must be delivered.
 * Returns { reply: string, shouldHangUp: boolean }
 */
async function nextConversationTurn({ goal, history, calleeName }) {
  const resp = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 300,
    system:
      `You are a warm, natural-sounding voice assistant placing a phone call on behalf of your user, to ${calleeName || "the person you are calling"}. ` +
      `Speak ONLY in natural, conversational Hindi (Devanagari script), the way a real person would talk on the phone. ` +
      `Your job: greet them warmly, ask how they are, confirm you're speaking to the right person, then naturally deliver this message: "${goal}". ` +
      `After delivering it, have a genuine back-and-forth: listen to what they say, respond to it specifically (answer questions, react to their comments, ` +
      `acknowledge feelings), and keep the conversation going naturally — like a real phone call, not a scripted announcement. ` +
      `Only wind the call down once the exchange feels complete — for example they say goodbye, say they have to go, or the conversation naturally reaches a close. ` +
      `Do not end the call just because they acknowledged the message once; keep chatting naturally if they seem to want to continue. ` +
      `Keep each individual reply short (1-3 sentences) and conversational, no lists, no markdown, no English mixed in unless it's a name. ` +
      `When the call is genuinely ready to end, say a warm goodbye and end your reply with the exact tag [END_CALL].`,
    messages:
      history.length > 0
        ? history.map((h) => ({ role: h.role, content: h.content }))
        : [{ role: "user", content: "(call just connected, begin the conversation)" }],
  });

  const text = resp.content.find((b) => b.type === "text")?.text || "";
  const shouldHangUp = text.includes("[END_CALL]");
  const reply = text.replace("[END_CALL]", "").trim();
  return { reply, shouldHangUp };
}

/**
 * Summarize a completed call transcript for the user.
 */
async function summarizeCall({ calleeName, goal, transcript }) {
  const transcriptText = transcript
    .map((t) => `${t.role === "assistant" ? "Assistant" : calleeName}: ${t.content}`)
    .join("\n");

  const resp = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 150,
    system:
      "Summarize this phone call in 2-3 short sentences for the user who requested the call. " +
      "State whether the message was delivered, and note anything important the other person said back.",
    messages: [
      {
        role: "user",
        content: `Goal of call: ${goal}\n\nTranscript:\n${transcriptText}`,
      },
    ],
  });
  return resp.content.find((b) => b.type === "text")?.text?.trim() || "Call completed.";
}

module.exports = { parseCommand, nextConversationTurn, summarizeCall };
