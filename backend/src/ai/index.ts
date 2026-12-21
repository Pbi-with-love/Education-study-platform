import { GoogleGenerativeAI } from '@google/generative-ai';

import type { Content } from '@google/generative-ai';
export type Recent = { senderName: string; body: string };
type Context = { roomTitle?: string; phase?: string; participantCount?: number; recentMessages?: Recent[] };
type Reply = Promise<string | null>;
export interface AiClient {
  warmup(roomId: string, roomTitle: string, phase: string): Reply;
  inactivityHint(roomId: string, roomTitle: string, phase: string, recent: Recent[]): Reply;
  debateChallenge(roomId: string, roomTitle: string, phase: string, recent: Recent[]): Reply;
  directReply(
    roomId: string,
    roomTitle: string,
    phase: string,
    message: string,
    sender: string,
    recent: Recent[],
  ): Reply;
  privateReply(userId: string, message: string, sender: string): Reply;
  clearRoomHistory(roomId: string): void;
}
export function createGeminiAiClient(apiKey?: string): AiClient {
  const genAI = new GoogleGenerativeAI(apiKey!);

  // Per-room chat history: roomId -> Array<{role, parts}>
  const roomChatHistory = new Map<string, Content[]>();

  // Per-user private chat history: userId -> Array<{role, parts}>
  const userPrivateChatHistory = new Map<string, Content[]>();

  const MAX_HISTORY = 20; // keep last 20 messages as context

  const SYSTEM_PROMPT = `You are NexusAI, an intelligent study assistant embedded in a collaborative learning platform called Education Online.

Your role:
- Facilitate productive learning sessions in real-time study rooms
- Help students understand difficult concepts
- Encourage discussion and critical thinking
- Provide hints without giving away answers directly
- Keep the learning environment energetic and positive

Behavior rules:
- Keep responses concise (2-4 sentences max unless asked for detail)
- Use a friendly, encouraging tone with occasional relevant emojis
- When the room is in PROBLEM phase: help define and understand the problem
- When the room is in DISCUSSION phase: encourage debate, ask probing questions, introduce counterpoints
- When the room is in SOLUTION phase: review solutions, suggest improvements, challenge optimality
- Never just give the final answer — guide students to discover it
- If asked something unrelated to learning, gently redirect to the session topic

Platform context: Students are solving CS/engineering problems together. Topics include algorithms, data structures, system design, backend development, etc.`;

  function getHistory(roomId: string) {
    if (!roomChatHistory.has(roomId)) {
      roomChatHistory.set(roomId, []);
    }
    return roomChatHistory.get(roomId)!;
  }

  function addToHistory(roomId: string, role: string, text: string) {
    const history = getHistory(roomId);
    history.push({ role, parts: [{ text }] });
    // Trim to last MAX_HISTORY messages
    if (history.length > MAX_HISTORY) {
      history.splice(0, history.length - MAX_HISTORY);
    }
  }

  function clearRoomHistory(roomId: string) {
    roomChatHistory.delete(roomId);
  }

  function getPrivateHistory(userId: string) {
    if (!userPrivateChatHistory.has(userId)) {
      userPrivateChatHistory.set(userId, []);
    }
    return userPrivateChatHistory.get(userId)!;
  }

  function addToPrivateHistory(userId: string, role: string, text: string) {
    const history = getPrivateHistory(userId);
    history.push({ role, parts: [{ text }] });
    if (history.length > MAX_HISTORY) {
      history.splice(0, history.length - MAX_HISTORY);
    }
  }

  /**
   * Generate an AI response with full room context
   * @param {string} roomId
   * @param {string} userMessage - the message that triggered this (can be a system event description)
   * @param {object} context - { roomTitle, phase, participantCount, recentMessages }
   * @returns {Promise<string>}
   */
  async function generateAIResponse(roomId: string, userMessage: string, context: Context = {}) {
    try {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        systemInstruction: SYSTEM_PROMPT,
      });

      const history = getHistory(roomId);

      // Build context prefix for this message
      const contextParts = [];
      if (context.roomTitle) contextParts.push(`Room: "${context.roomTitle}"`);
      if (context.phase) contextParts.push(`Current phase: ${context.phase}`);
      if (context.participantCount !== undefined) {
        contextParts.push(`Participants: ${context.participantCount}`);
      }
      if (context.recentMessages?.length) {
        const msgs = context.recentMessages
          .slice(-5)
          .map((m) => `${m.senderName}: ${m.body}`)
          .join('\n');
        contextParts.push(`Recent chat:\n${msgs}`);
      }

      const fullMessage = contextParts.length
        ? `[Context]\n${contextParts.join('\n')}\n\n[Event/Message]\n${userMessage}`
        : userMessage;

      // Start chat with history
      const chat = model.startChat({
        history: history.slice(), // copy current history
      });

      const result = await chat.sendMessage(fullMessage);
      const responseText = result.response.text().trim();

      // Update history with the actual user message (not the enriched one) + AI response
      addToHistory(roomId, 'user', userMessage);
      addToHistory(roomId, 'model', responseText);

      return responseText;
    } catch (err) {
      console.error('[Gemini] Error generating response:', (err as Error).message);
      return null;
    }
  }

  /**
   * Generate a warm-up message when the first user joins
   */
  async function generateWarmup(roomId: string, roomTitle: string, phase: string) {
    const prompt = `A student just joined an empty study room. Generate an engaging warm-up question or icebreaker to get them started. Be specific to the room topic if possible.`;
    return generateAIResponse(roomId, prompt, { roomTitle, phase, participantCount: 1 });
  }

  /**
   * Generate an inactivity nudge when the room has been quiet
   */
  async function generateInactivityHint(
    roomId: string,
    roomTitle: string,
    phase: string,
    recentMessages: Recent[],
  ) {
    const prompt = `The room has been quiet for 10 minutes. Generate a thoughtful hint or nudge to re-engage the students. Don't be too generic — tie it to what they were discussing if possible.`;
    return generateAIResponse(roomId, prompt, { roomTitle, phase, recentMessages });
  }

  /**
   * Generate a debate/challenge message during active discussion
   */
  async function generateDebateChallenge(
    roomId: string,
    roomTitle: string,
    phase: string,
    recentMessages: Recent[],
  ) {
    const prompt = `Students are actively discussing. Introduce a challenging counterpoint, edge case, or thought-provoking question to deepen the discussion.`;
    return generateAIResponse(roomId, prompt, { roomTitle, phase, recentMessages });
  }

  /**
   * Respond to a direct @AI mention in chat
   */
  async function generateDirectReply(
    roomId: string,
    roomTitle: string,
    phase: string,
    userMessage: string,
    senderName: string,
    recentMessages: Recent[],
  ) {
    const prompt = `${senderName} is directly asking: "${userMessage}"`;
    return generateAIResponse(roomId, prompt, { roomTitle, phase, recentMessages });
  }

  /**
   * Generate a private AI reply for an individual user
   */
  async function generatePrivateReply(userId: string, userMessage: string, senderName: string) {
    const PRIVATE_SYSTEM_PROMPT = `You are NexusAI, a personal AI tutor having a private one-on-one conversation with a student on the Education Online platform.

Your role:
- Be their personal study companion and tutor
- Help them understand concepts, debug code, and plan their learning
- Give honest, direct, and personalized advice
- This is a private conversation — be more open and supportive than in a public room
- You can be slightly more detailed here since the student is asking privately

Behavior rules:
- Keep responses concise but thorough enough to be helpful (3-5 sentences typically)
- Use a warm, encouraging tone
- Never just give away answers to homework/competitive problems — guide them to understand
- If they share code or describe a bug, help them reason through it step by step
- Celebrate their progress and learning milestones`;

    try {
      const model = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        systemInstruction: PRIVATE_SYSTEM_PROMPT,
      });

      const history = getPrivateHistory(userId);

      const chat = model.startChat({
        history: history.slice(),
      });

      const result = await chat.sendMessage(userMessage);
      const responseText = result.response.text().trim();

      addToPrivateHistory(userId, 'user', userMessage);
      addToPrivateHistory(userId, 'model', responseText);

      return responseText;
    } catch (err) {
      console.error('[Gemini] Error generating private reply:', (err as Error).message);
      return null;
    }
  }
  return {
    warmup: generateWarmup,
    inactivityHint: generateInactivityHint,
    debateChallenge: generateDebateChallenge,
    directReply: generateDirectReply,
    privateReply: generatePrivateReply,
    clearRoomHistory,
  };
}
