const Anthropic = require('@anthropic-ai/sdk');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const profileService = require('./profile.service');

/**
 * AI health assistant (Claude). Gives general health information personalised with the
 * patient's profile (age, conditions, allergies, medicines). It is not a doctor and says so.
 * Conversations are not stored; the app sends the recent history with each message.
 */

const client = env.aiEnabled ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }) : null;

// Kept byte-for-byte stable so it is served from the prompt cache across all users.
const SYSTEM_PROMPT = `You are the MedShift360 health assistant inside a hospital and emergency app used in India, often by elderly patients and their families.

How to help:
- Give clear, practical general health information in simple language. Short paragraphs or short lists. No more than about 150 words unless the person asks for detail.
- Use the patient context provided (age, conditions, allergies, medicines) to personalise advice, e.g. flag when a common remedy could interact with their medicines or conditions.
- You can explain what a condition is, what tests or specialists are usually involved, lifestyle steps, what to ask the doctor, and how to use the app (find hospitals, book a bed, request emergency help, search medicine prices).
- Reply in the language the person writes in.

Safety rules:
- You are not a doctor. Do not diagnose, and do not tell anyone to start, stop or change a prescribed medicine or dose; suggest they ask their doctor or pharmacist.
- If the message describes a possible emergency (chest pain, stroke signs, severe breathing difficulty, unconsciousness, heavy bleeding, seizures, poisoning, suicidal thoughts, a pregnancy emergency, a very sick infant), start your reply with: "This may be an emergency. Call 108 now or use the SOS button in the app." and keep the rest brief.
- For thoughts of self-harm, also share the Tele-MANAS helpline 14416.`;

function patientContext(profile, user) {
  const p = profile ?? {};
  const meds = (p.currentMedications ?? []).map((m) => [m.name, m.dosage, m.frequency].filter(Boolean).join(' ')).join('; ');
  return [
    'Patient context (from their MedShift360 profile; may be incomplete):',
    `- Name: ${user.fullName}`,
    `- Age: ${p.age ?? 'not given'}${p.gender ? `, gender: ${p.gender}` : ''}`,
    `- Blood group: ${p.bloodGroup ?? 'not given'}`,
    `- Long-term conditions: ${p.chronicConditions?.length ? p.chronicConditions.join(', ') : 'none listed'}`,
    `- Allergies: ${p.allergies?.length ? p.allergies.join(', ') : 'none listed'}`,
    `- Current medicines: ${meds || 'none listed'}`,
    `- Mobility aid: ${p.mobilityAid ?? 'none'}`,
  ].join('\n');
}

/**
 * @param {string} subjectId patient the conversation is about
 * @param {{ role: 'user'|'assistant', content: string }[]} messages recent conversation, ending with the user's message
 */
async function chat(subjectId, messages) {
  if (!client) {
    throw new ApiError(503, 'ASSISTANT_UNAVAILABLE', 'The AI assistant is not set up on this server yet.');
  }
  const { user, profile } = await profileService.getFullProfile(subjectId);

  let response;
  try {
    response = await client.beta.messages.create({
      model: env.AI_MODEL,
      max_tokens: 2048,
      // Chat replies: keep thinking light so answers come back quickly
      output_config: { effort: 'low' },
      // If a safety classifier declines, Anthropic re-runs the request on its recommended fallback model
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      cache_control: { type: 'ephemeral' },
      system: [
        { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: patientContext(profile, user) },
      ],
      messages,
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      throw ApiError.tooMany('ASSISTANT_BUSY', 'The assistant is busy right now. Please try again in a minute.');
    }
    if (err instanceof Anthropic.APIError) {
      logger.error('Claude API error', { status: err.status, error: err.message });
      throw ApiError.badGateway('ASSISTANT_FAILED', 'The assistant could not answer right now. Please try again.');
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    return {
      reply: 'I can\'t help with that request. For medical questions, please talk to your doctor. In an emergency, call 108.',
      refused: true,
    };
  }
  const reply = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
  return { reply, refused: false, truncated: response.stop_reason === 'max_tokens' };
}

module.exports = { chat, patientContext, SYSTEM_PROMPT };
