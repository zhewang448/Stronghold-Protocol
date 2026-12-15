import { llmIntegrationEnabledNow } from '../../server/match/llmGate.js';
import { ExternalAI } from '../../server/match/externalAI.js';

// Only host registration, dispatch and CLI integration require a development build.
export const externalHost = { skip: llmIntegrationEnabledNow ? false : 'External AI host disabled in this build' };

// Exercise plan execution and feedback without enabling the external strategy or starting a transport.
export function replayAdvisor(m, plan) {
  const ai = new ExternalAI(m, { mode: 'plan' }, true);
  if (plan) ai.planFor = () => plan;
  m.externalAI = ai;
  return ai;
}
