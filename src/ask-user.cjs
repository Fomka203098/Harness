// Interactive question tool shared by ChatGPT/Codex, OpenCode and API models.
const ASK_TOOL = 'ask_user'
const askDescription =
  'Ask the user a clarifying question when a decision or missing detail blocks accurate progress, and wait for the answer without ending the task. The task continues automatically after the user answers. Ask one concise, specific question at a time.'
const askFields = {
  type: 'object',
  properties: {
    question: {
      type: 'string',
      description: 'A concise question for the user in their language.',
    },
  },
  required: ['question'],
  additionalProperties: false,
}
const askGuide = `Interactive questions:
- When a choice, permission-like decision or missing detail really blocks accurate progress, call ask_user with one concise question instead of guessing or ending the task with a question.
- After asking, wait: the user's answer arrives as the tool result and you continue the same task without repeating finished work.
- Do not use ask_user for small details you can decide safely, and do not ask several questions at once.`

function isAskTool(name) {
  return typeof name === 'string' && (name === ASK_TOOL || /(?:^|[_.:/-])ask_user$/.test(name))
}
function readQuestion(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('bad question')
  const keys = Object.keys(args)
  if (keys.length !== 1 || keys[0] !== 'question') throw Error('bad question')
  if (typeof args.question !== 'string') throw Error('bad question')
  const question = args.question.trim()
  if (!question || question.length > 4000 || question.includes('\0')) throw Error('bad question')
  return question
}
function askSchema() {
  return { name: ASK_TOOL, description: askDescription, inputSchema: askFields }
}
function openAiAskTool() {
  return {
    type: 'function',
    function: { name: ASK_TOOL, description: askDescription, parameters: askFields },
  }
}
module.exports = {
  ASK_TOOL,
  askDescription,
  askFields,
  askGuide,
  isAskTool,
  readQuestion,
  askSchema,
  openAiAskTool,
}
