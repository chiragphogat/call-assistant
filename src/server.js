require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const twilio = require("twilio");
const { findContact } = require("./contacts");

// Set AI_PROVIDER in .env to "scripted" | "gemini" | "claude" (default: claude)
const provider = process.env.AI_PROVIDER || "claude";
const brainModule =
  provider === "scripted" ? "./scriptedBrain" : provider === "gemini" ? "./geminiBrain" : "./claude";
const { parseCommand, nextConversationTurn, summarizeCall } = require(brainModule);
console.log(`Using AI provider: ${provider}`);

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());
app.use(express.static("public"));

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
const VoiceResponse = twilio.twiml.VoiceResponse;

// In-memory store of active call state, keyed by Twilio CallSid.
// Swap for Redis/DB if you need this to survive restarts or scale > 1 process.
const activeCalls = new Map();

// Stores completed call results (summary + transcript) so the webpage can
// poll and display them. Keyed by CallSid.
const completedCalls = new Map();

/**
 * STEP 1 (alternate): You send a natural language command here, e.g.
 * POST /command  { "text": "call chirag and tell him I am coming in 5 minutes" }
 */
app.post("/command", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Missing 'text'" });

    const { contactName, message } = await parseCommand(text);
    const phoneNumber = findContact(contactName);
    if (!phoneNumber) {
      return res.status(404).json({ error: `No contact found for '${contactName}'` });
    }

    const call = await client.calls.create({
      to: phoneNumber,
      from: process.env.TWILIO_PHONE_NUMBER,
      url: `${process.env.PUBLIC_BASE_URL}/voice/answer?goal=${encodeURIComponent(
        message
      )}&calleeName=${encodeURIComponent(contactName)}`,
      statusCallback: `${process.env.PUBLIC_BASE_URL}/voice/status`,
      statusCallbackEvent: ["completed"],
    });

    res.json({ status: "calling", callSid: call.sid, contactName, message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * STEP 1b: Direct version — no AI parsing, just structured input.
 * POST /command/direct  { "contactName": "mummy", "message": "I am coming in 5 minutes" }
 * Used by the mobile web UI (public/index.html).
 */
app.post("/command/direct", async (req, res) => {
  try {
    const { contactName, message } = req.body;
    if (!contactName || !message) {
      return res.status(400).json({ error: "Missing 'contactName' or 'message'" });
    }

    const phoneNumber = findContact(contactName);
    if (!phoneNumber) {
      return res.status(404).json({ error: `No contact found for '${contactName}'` });
    }

    const call = await client.calls.create({
      to: phoneNumber,
      from: process.env.TWILIO_PHONE_NUMBER,
      url: `${process.env.PUBLIC_BASE_URL}/voice/answer?goal=${encodeURIComponent(
        message
      )}&calleeName=${encodeURIComponent(contactName)}`,
      statusCallback: `${process.env.PUBLIC_BASE_URL}/voice/status`,
      statusCallbackEvent: ["completed"],
    });

    res.json({ status: "calling", callSid: call.sid, contactName, message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Poll this after placing a call to check for the summary/transcript.
 * GET /call-status/:callSid
 */
app.get("/call-status/:callSid", (req, res) => {
  const result = completedCalls.get(req.params.callSid);
  if (result) {
    res.json({ status: "done", ...result });
  } else {
    res.json({ status: "pending" });
  }
});

/**
 * STEP 2: Twilio hits this when the call is answered.
 * We start the conversation loop.
 */
app.post("/voice/answer", async (req, res) => {
  const goal = req.query.goal;
  const calleeName = req.query.calleeName;
  const callSid = req.body.CallSid;

  activeCalls.set(callSid, { goal, calleeName, history: [], transcript: [] });

  const { reply, shouldHangUp } = await nextConversationTurn({ goal, history: [], calleeName });
  const state = activeCalls.get(callSid);
  state.history.push({ role: "assistant", content: reply });
  state.transcript.push({ role: "assistant", content: reply });

  const twiml = new VoiceResponse();
  speakAndGather(twiml, reply, shouldHangUp, goal, calleeName);
  res.type("text/xml").send(twiml.toString());
});

/**
 * STEP 3: Twilio posts here with what the callee said (SpeechResult),
 * after each <Gather>. We feed it to Claude and respond again.
 */
app.post("/voice/respond", async (req, res) => {
  const callSid = req.body.CallSid;
  const said = req.body.SpeechResult || "(no speech detected)";
  const goal = req.query.goal;
  const calleeName = req.query.calleeName;

  const state = activeCalls.get(callSid) || { goal, calleeName, history: [], transcript: [] };
  state.history.push({ role: "user", content: said });
  state.transcript.push({ role: "user", content: said });

  const { reply, shouldHangUp } = await nextConversationTurn({
    goal,
    history: state.history,
    calleeName,
  });
  state.history.push({ role: "assistant", content: reply });
  state.transcript.push({ role: "assistant", content: reply });
  activeCalls.set(callSid, state);

  const twiml = new VoiceResponse();
  speakAndGather(twiml, reply, shouldHangUp, goal, calleeName);
  res.type("text/xml").send(twiml.toString());
});

function speakAndGather(twiml, reply, shouldHangUp, goal, calleeName) {
  twiml.say({ voice: "Polly.Aditi", language: "en-IN" }, reply);
  if (shouldHangUp) {
    twiml.hangup();
    return;
  }
  twiml.gather({
    input: "speech",
    language: "en-IN",
    action: `/voice/respond?goal=${encodeURIComponent(goal)}&calleeName=${encodeURIComponent(
      calleeName
    )}`,
    method: "POST",
    speechTimeout: "auto",
  });
  // If Gather times out with no speech, loop back and try once more.
  twiml.redirect(
    `/voice/respond?goal=${encodeURIComponent(goal)}&calleeName=${encodeURIComponent(calleeName)}`
  );
}

/**
 * STEP 4: Twilio posts here when the call completes.
 * We generate a summary and text it to you.
 */
app.post("/voice/status", async (req, res) => {
  const callSid = req.body.CallSid;
  const state = activeCalls.get(callSid);
  res.sendStatus(200); // ack Twilio immediately

  if (!state) return;

  try {
    const summary = await summarizeCall({
      calleeName: state.calleeName,
      goal: state.goal,
      transcript: state.transcript,
    });

    const transcriptText = state.transcript
      .map((t) => `${t.role === "assistant" ? "Assistant" : state.calleeName}: ${t.content}`)
      .join("\n");

    // Log to terminal
    console.log("\n========== CALL COMPLETE ==========");
    console.log(`Callee: ${state.calleeName}`);
    console.log(`Goal: ${state.goal}`);
    console.log(`Summary: ${summary}`);
    console.log("--- Transcript ---");
    console.log(transcriptText);
    console.log("====================================\n");

    // Store for the webpage to pick up
    completedCalls.set(callSid, {
      calleeName: state.calleeName,
      goal: state.goal,
      summary,
      transcript: state.transcript,
      completedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Failed to summarize/send:", err);
  } finally {
    activeCalls.delete(callSid);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Call assistant listening on port ${PORT}`));