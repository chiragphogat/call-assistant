// Gemini-based version of the conversation brain, using Google's Gemini API
// directly via REST (no SDK dependency needed). Drop-in alternative to claude.js.

const GEMINI_MODEL = "gemini-3.1-flash-lite";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

async function callGemini(systemInstruction, contents) {
  const resp = await fetch(GEMINI_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
    }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error?.message || `Gemini API error: ${resp.status}`);
  }
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
}

async function parseCommand(commandText) {
  const raw = await callGemini(
    "You extract structured call instructions from a user's spoken command. " +
      "Respond ONLY with JSON, no markdown fences, no preamble. " +
      'Schema: {"contactName": string, "message": string}. ' +
      "contactName is who to call. message is what to tell them, rephrased as a " +
      "clear first-person statement the caller (an assistant calling on the user's behalf) can relay.",
    [{ role: "user", parts: [{ text: commandText }] }]
  );
  return JSON.parse(raw.trim());
}

async function nextConversationTurn({ goal, history, calleeName }) {
  const systemInstruction =
    `You are a warm, natural-sounding voice assistant placing a phone call on behalf of your user, to ${calleeName || "the person you are calling"}. ` +
    `Speak in Hinglish — Hindi written in Roman/English letters, the way Indians naturally text and talk (e.g. "Haan, main theek hoon, aap kaise ho?"), not Devanagari script. ` +
    `Your job: greet them warmly, confirm you're speaking to the right person, then naturally deliver this message: "${goal}". ` +
    `After delivering it, have a genuine but FOCUSED back-and-forth: listen to what they say and respond directly to it. ` +
    `Do not add generic filler, unrelated remarks, or padding — every sentence you say should serve the conversation, not just fill time. ` +
    `You have NO ability to look anything up online — you cannot search for people, places, phone numbers, businesses, institutions, addresses, or any live information. ` +
    `If the person asks you to find or check something like that, do NOT hang up and do NOT ignore them — instead, politely say in Hinglish that you can't look that up right now since you're only relaying a message, ` +
    `and offer to pass their question along to your user. Then continue the conversation naturally — do not end the call abruptly because of this. ` +
    `Only wind the call down once the exchange feels genuinely complete — they say goodbye, say they have to go, or there's nothing more to discuss. ` +
    `Keep each reply short (1-2 sentences), natural, conversational Hinglish, no lists, no markdown. ` +
    `When the call is genuinely ready to end, say a warm goodbye and end your reply with the exact tag [END_CALL].`;

  const contents =
    history.length > 0
      ? history.map((h) => ({
          role: h.role === "assistant" ? "model" : "user",
          parts: [{ text: h.content }],
        }))
      : [{ role: "user", parts: [{ text: "(call just connected, begin the conversation)" }] }];

  const text = await callGemini(systemInstruction, contents);
  const shouldHangUp = text.includes("[END_CALL]");
  const reply = text.replace("[END_CALL]", "").trim();
  return { reply, shouldHangUp };
}

async function summarizeCall({ calleeName, goal, transcript }) {
  const transcriptText = transcript
    .map((t) => `${t.role === "assistant" ? "Assistant" : calleeName}: ${t.content}`)
    .join("\n");

  const summary = await callGemini(
    "Summarize this phone call in 2-3 short sentences for the user who requested the call. " +
      "State whether the message was delivered, and note anything important the other person said back.",
    [{ role: "user", parts: [{ text: `Goal of call: ${goal}\n\nTranscript:\n${transcriptText}` }] }]
  );
  return summary.trim() || "Call completed.";
}

module.exports = { parseCommand, nextConversationTurn, summarizeCall };