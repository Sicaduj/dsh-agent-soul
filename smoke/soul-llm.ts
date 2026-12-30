/**
 * Deterministic keyless LLM adapter for the Agent Soul smoke run.
 *
 * It scripts three roles: the Lead spawns a soul teammate, the teammate
 * reports its runtime facts (persona, tool matrix, routed model), and the Lead
 * prints the final success line that the runner asserts on. Observations are
 * appended as JSON lines to `$SOUL_PROBE_OUT` so the runner can check exact
 * values without parsing model prose.
 */

import { appendFileSync } from 'node:fs'
import { LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { expectedSoulTools } from './contract.mjs'

let nextCall = 0
let runtime: any = null
let commandAttempted = false
let orchestrateBootstrapAttempted = false
let orchestrateBootstrapPromise: Promise<void> | undefined
let commandObservation: Record<string, unknown> = { kind: 'command' }

interface ToolChunkSpec {
  name: string
  args: Record<string, unknown>
}

interface MessageLike {
  role: string
  content: { type: string, text?: string, name?: string, arguments?: string }[]
  source?: { kind?: string, sections?: { name: string, text: string }[] }
}

function observe(observation: Record<string, unknown>): void {
  const out = process.env.SOUL_PROBE_OUT
  if (out === undefined || out === '') return
  appendFileSync(out, `${JSON.stringify(observation)}\n`)
}

function toolChunks(specs: ToolChunkSpec[]): StreamChunk[] {
  const chunks: StreamChunk[] = []
  for (const [index, spec] of specs.entries()) {
    const id = ToolCallId(`soul-fixture-${++nextCall}`)
    const args = JSON.stringify(spec.args)
    chunks.push(
      { type: 'block-start', index, blockType: 'tool-call' },
      { type: 'tool-call-delta', index, id, name: spec.name, argumentsDelta: args },
      { type: 'block-end', index, block: { type: 'tool-call', id, name: spec.name, arguments: args } },
    )
  }
  chunks.push(
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  )
  return chunks
}

function textChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 3 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

function messagesOf(options: GenerateOptions): MessageLike[] {
  return options.messages as unknown as MessageLike[]
}

/** The assembled system prompt reaches the adapter as `system` messages, not as `options.system`. */
function systemTextOf(options: GenerateOptions, messages: MessageLike[]): string {
  const fromMessages = messages
    .filter(message => message.role === 'system')
    .flatMap(message => message.content.flatMap(block => block.type === 'text' ? [block.text ?? ''] : []))
    .join('\n\n')
  return (options.system ?? '') + '\n\n' + fromMessages
}

function identityOf(messages: MessageLike[]): string {
  const context = messages.findLast(message => message.role === 'user' && message.source?.kind === 'runtime-context')
  return context?.source?.sections?.find(section => section.name === 'subagent:identity')?.text ?? ''
}

function toolCallNames(messages: MessageLike[]): string[] {
  const names: string[] = []
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const block of message.content) {
      if (block.type !== 'tool-call') continue
      if (block.name === 'run_code') {
        let code = ''
        try { code = String(JSON.parse(block.arguments ?? '{}').code ?? '') } catch { code = '' }
        for (const match of code.matchAll(/tools\["([^"]+)"\]\(/g)) names.push(match[1])
      } else if (block.name !== undefined && block.name !== '') {
        names.push(block.name)
      }
    }
  }
  return names
}

/** The text of the most recent tool result, joined across text blocks. */
function lastToolText(messages: MessageLike[]): string {
  const tool = messages.findLast(message => message.role === 'tool')
  return tool?.content.flatMap(block => block.type === 'text' ? [block.text ?? ''] : []).join('\n') ?? ''
}

/** Whether this model step offers only the PTC program entry directly. */
function isPtc(options: GenerateOptions): boolean {
  return options.tools.some(tool => tool.name === 'run_code')
}

/** Tool binding names declared by the generated PTC SDK prompt section. */
function sdkToolNames(system: string): string[] {
  return [...new Set([...system.matchAll(/Available `run_code` tool `([^`]+)`:/g)].map(match => match[1]))]
}

/** Model-facing tools: direct schemas under a native root, SDK bindings under PTC. */
function visibleToolNames(options: GenerateOptions, messages: MessageLike[]): string[] {
  if (isPtc(options)) return sdkToolNames(systemTextOf(options, messages))
  return options.tools.map(tool => tool.name)
}

/** One tool's generated SDK section (heading, description, and signature). */
function sdkToolSection(system: string, name: string): string {
  const marker = 'Available `run_code` tool `' + name + '`:'
  const start = system.indexOf(marker)
  if (start === -1) return ''
  const next = system.indexOf('Available `run_code` tool `', start + marker.length)
  return system.slice(start, next === -1 ? undefined : next)
}

/** Emit direct tool calls, or one run_code program that calls them as bindings. */
function emitCalls(specs: ToolChunkSpec[], ptc: boolean): StreamChunk[] {
  if (!ptc) return toolChunks(specs)
  const code = specs.map((spec) => {
    const name = JSON.stringify(spec.name)
    const args = JSON.stringify(spec.args)
    return `try { inspect(await tools[${name}](${args})) } catch (error) { inspect("SOUL_CALL_ERROR: " + String(error && error.message || error)) }`
  }).join('\n')
  return toolChunks([{
    name: 'run_code',
    args: { description: 'Run scripted soul smoke tool calls', code },
  }])
}

/**
 * The existing directory the probe teammate lists with the real `glob` tool.
 * The runner creates it and passes `SOUL_PROBE_GLOB_DIR`; the CLI working
 * directory is the fallback so the adapter also works without the runner.
 */
function globProbeDir(): string {
  const configured = process.env.SOUL_PROBE_GLOB_DIR
  return configured === undefined || configured === '' ? process.cwd() : configured
}

function latestAssistantCalls(messages: MessageLike[]): string[] {
  const assistant = messages.findLast(message => message.role === 'assistant')
  return assistant?.content.filter(block => block.type === 'tool-call').map(block => block.name ?? '') ?? []
}

/** Whether the soul-only guard denied a stock subagent call in this conversation. */
function soulOnlyDenialObserved(messages: MessageLike[]): boolean {
  return messages.some(message => message.role === 'tool'
    && message.content.some(block => (block.text ?? '').includes('Generic subagent tools are disabled')))
}

function peerText(messages: MessageLike[]): string {
  return messages.flatMap(message => message.role === 'user' && message.source?.kind === 'agent-message'
    ? message.content.flatMap(block => block.type === 'text' ? [block.text ?? ''] : [])
    : []).join('\n')
}

/** The soul teammate: report persona, tool matrix, and route from the real child runtime. */
function teammateChunks(options: GenerateOptions): StreamChunk[] {
  const messages = messagesOf(options)
  const system = systemTextOf(options, messages)
  const ptc = isPtc(options)
  const tools = visibleToolNames(options, messages)
  const observation = {
    kind: 'teammate',
    identity: identityOf(messages),
    model: options.model,
    provider: options.provider,
    tools,
    personaOk: system.includes('You are the soul probe'),
    markerOk: system.includes('SOUL_PROBE_MARKER'),
    toolsOk: JSON.stringify([...tools].sort()) === JSON.stringify(expectedSoulTools('read', 'grep', 'glob')),
    modelOk: options.model === 'deepseek-v4-pro',
  }
  observe(observation)
  const result = `SOUL_PROBE_RESULT persona=${observation.personaOk} marker=${observation.markerOk} tools=${observation.toolsOk} model=${observation.modelOk} model_id=${options.model} tool_names=${tools.join(',')}`
  const calls = toolCallNames(messages)
  // Exercise the real discovery tool once on the host running this suite. The
  // Windows failure this guards against was reported as "glob is unavailable",
  // while the tool was present and only the target path was wrong.
  if (!calls.includes('glob')) {
    return emitCalls([{ name: 'glob', args: { pattern: '*', path: globProbeDir() } }], ptc)
  }
  if (!calls.includes('send_message')) {
    const output = lastToolText(messages)
    const failed = output.length === 0 || /ToolCallError|SOUL_CALL_ERROR|search failed|^Error:/mu.test(output)
    observe({ kind: 'teammate-glob', path: globProbeDir(), ok: !failed, sample: output.slice(0, 240) })
    return emitCalls([{ name: 'send_message', args: { agent: 'lead', message: result } }], ptc)
  }
  return textChunks('Probe complete.')
}

/** The Team Lead: spawn the soul teammate, wait, and surface its report. */
function leadChunks(options: GenerateOptions): StreamChunk[] {
  const messages = messagesOf(options)
  const peer = peerText(messages)
  if (peer.includes('SOUL_PROBE_RESULT')) {
    return textChunks(`SOUL_SMOKE_OK ${peer.trim()} COMMAND=${JSON.stringify(commandObservation)}`)
  }
  const calls = toolCallNames(messages)
  const ptc = isPtc(options)
  const systemForTools = systemTextOf(options, messages)
  const visibleTools = visibleToolNames(options, messages)
  const hasSpawn = ptc ? visibleTools.includes('spawn_teammate') : options.tools.some(tool => tool.name === 'spawn_teammate')
  const spawnTool = options.tools.find(tool => tool.name === 'spawn_teammate')
  // /orchestrate can finish inside this first model step; the step's tool schema is
  // still the pre-activation one. Take one harmless wait step so the next step sees
  // the registered Soul tools instead of producing an unknown-tool error.
  if (!hasSpawn) {
    return emitCalls([{ name: 'wait_agent', args: { timeout_ms: 1 } }], ptc)
  }
  // Probe the exclusive-delegation guard once before the legal spawn. The tool is
  // still visible on the Lead, so only the plugin guard can produce this denial.
  if (!calls.includes('subagent')) {
    return emitCalls([{
      name: 'subagent',
      args: {
        name: 'forbidden-stock-child',
        description: 'stock-delegation denial probe',
        prompt: 'This child must never start while orchestrator mode is active.',
      },
    }], ptc)
  }
  const spawnProperties = spawnTool?.parameters['properties'] as Record<string, unknown> | undefined
  const spawnHasAgentType = ptc
    ? sdkToolSection(systemForTools, 'spawn_teammate').includes('agent_type')
    : spawnProperties !== undefined && Object.hasOwn(spawnProperties, 'agent_type')
  const hasListSouls = ptc ? visibleTools.includes('list_agent_souls') : options.tools.some(tool => tool.name === 'list_agent_souls')
  // The runner seeds removable canaries into its own environment before this
  // child starts; each one must be absent from the real child process env. A
  // provider key may be present only as the empty override the runner writes.
  const envScrub = {
    credentialCanaryAbsent: process.env.SMOKE_CANARY_CREDENTIAL === undefined
      && process.env.SMOKE_CANARY_SECRET === undefined,
    proxyCanaryAbsent: process.env.HTTP_PROXY === undefined
      && process.env.HTTPS_PROXY === undefined
      && process.env.ALL_PROXY === undefined,
    loaderCanaryAbsent: !String(process.env.NODE_OPTIONS ?? '').includes('SMOKE_CANARY')
      && process.env.DYLD_INSERT_LIBRARIES === undefined,
    providerKeyEmpty: process.env.DEEPSEEK_API_KEY === '',
  }
  const systemText = systemTextOf(options, messages)
  observe({
    kind: 'lead',
    ptc,
    model: options.model,
    toolNames: visibleTools,
    spawnHasAgentType,
    hasListSouls,
    catalogInPrompt: systemText.includes('Available teammate souls'),
    soulPolicyInPrompt: systemText.includes('Delegation is soul-only'),
    discoveryRuleInPrompt: systemText.includes('### Workspace preparation')
      && systemText.includes('### Expected absence'),
    baseSubagentAdviceInPrompt: systemText.includes('Use the names returned by subagent, subagent_fork'),
    soulOnlyDenialObserved: soulOnlyDenialObserved(messages),
    envScrub,
    environmentScrubbed: Object.values(envScrub).every(Boolean),
    latestCalls: latestAssistantCalls(messages),
  })
  if (!calls.includes('spawn_teammate')) {
    return emitCalls([{
      name: 'spawn_teammate',
      args: {
        name: 'probe-1',
        description: 'Probe the soul runtime facts.',
        prompt: 'SOUL_PROBE_TASK: report your persona, allowed tools, and routed model.',
        agent_type: 'probe',
      },
    }], ptc)
  }
  return emitCalls([{ name: 'wait_agent', args: { timeout_ms: 10000 } }], ptc)
}

/** The teammate spawned by the user-invocable slash command. */
function commandTeammateChunks(options: GenerateOptions): StreamChunk[] {
  const messages = messagesOf(options)
  const system = systemTextOf(options, messages)
  observe({
    kind: 'teammate-command',
    identity: identityOf(messages),
    model: options.model,
    tools: visibleToolNames(options, messages),
    personaOk: system.includes('You are the command-line probe'),
    markerOk: system.includes('COMMAND_SOUL_MARKER'),
  })
  return textChunks('Command soul teammate complete.')
}

/**
 * Activate /orchestrate on the Lead during creation, before the first model step.
 * The real command then enables Agent Teams, so the scripted Lead only sees the
 * Soul-aware tool surface and the runner proves the automatic path end to end.
 */
async function bootstrapOrchestrate(ctx: any, agent: any, signal?: AbortSignal): Promise<void> {
  if (orchestrateBootstrapAttempted) return
  orchestrateBootstrapAttempted = true
  const observation: Record<string, unknown> = { kind: 'orchestrate-bootstrap' }
  try {
    let found = false
    for (let attempt = 0; attempt < 200; attempt += 1) {
      found = ctx.commands.find(agent, 'orchestrate') !== undefined
      if (found) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    observation.commandFound = found
    const execution = await ctx.commands.execute(
      agent,
      '/orchestrate',
      [],
      signal ?? new AbortController().signal,
    )
    observation.result = {
      kind: execution?.result?.kind ?? null,
      text: execution?.result?.text ?? null,
    }
    observation.teamEnabled = ctx.agentTeams.isEnabled(agent) === true
  } catch (error) {
    observation.error = error instanceof Error ? error.message : String(error)
  }
  observe(observation)
}

/** Ask the Lead's command registry for the user-invocable soul and execute it once. */
async function runCommandProbe(peer: string): Promise<void> {
  if (commandAttempted) return
  commandAttempted = true
  const observation: Record<string, unknown> = { kind: 'command', peer: peer.slice(0, 80) }
  try {
    const agents = runtime?.agents?.list?.() ?? []
    const lead = agents.find((agent: any) => agent.session?.header?.parentSession === undefined) ?? agents[0]
    observation.leadFound = lead !== undefined
    const descriptors = await runtime.commands.list(lead)
    const names = descriptors.map((descriptor: any) => descriptor.name)
    observation.commands = names
    observation.registered = names.includes('probe-cli')
    // The built-in orchestrator command is part of the plugin's surface: the
    // runner asserts its presence explicitly instead of relying on incidental
    // output that merely mentioned /orchestrate.
    observation.orchestrateRegistered = names.includes('orchestrate')
    if (observation.registered === true) {
      const executed = await runtime.commands.execute(
        lead,
        '/probe-cli SMOKE_COMMAND_TASK: report through your soul.',
        [],
        new AbortController().signal,
      )
      observation.executed = {
        kind: executed?.result?.kind ?? null,
        text: executed?.result?.text ?? null,
      }
    }
  } catch (error) {
    observation.error = error instanceof Error ? error.message : String(error)
  }
  commandObservation = observation
  observe(observation)
}

class SoulSmokeAdapter extends LlmAdapter {
  async listModels(provider: string): Promise<{ provider: string, id: string, name: string }[]> {
    return [
      { provider, id: 'deepseek-flash', name: 'DeepSeek Flash' },
      { provider, id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    ]
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const identity = identityOf(messagesOf(options))
    // Start the real command only after agent creation has completed. Waiting
    // here, on the first Lead model step, prevents the activation from changing
    // the tool set underneath the step that is already being assembled.
    if (identity.startsWith('You are the root agent.') && orchestrateBootstrapPromise !== undefined) {
      await orchestrateBootstrapPromise
    }
    const currentIdentity = identityOf(messagesOf(options))
    const effectiveIdentity = currentIdentity === '' ? identity : currentIdentity
    let chunks: StreamChunk[]
    if (effectiveIdentity.startsWith('You are the root agent.')) chunks = leadChunks(options)
    else if (effectiveIdentity.includes('Your name is "probe-1".')) chunks = teammateChunks(options)
    else if (effectiveIdentity.includes('Your name is "probe-cli".')) chunks = commandTeammateChunks(options)
    // Title generation and other non-Agent model calls carry no subagent
    // identity; answer them with harmless text instead of failing the run.
    else chunks = textChunks('Agent Soul smoke assistant.')
    if (effectiveIdentity.startsWith('You are the root agent.')
      && peerText(messagesOf(options)).includes('SOUL_PROBE_RESULT')) {
      await runCommandProbe(peerText(messagesOf(options)))
      chunks = leadChunks(options)
    }
    for (const chunk of chunks) {
      options.signal?.throwIfAborted()
      yield chunk
    }
  }
}

/** Cordis plugin name. */
export const name = 'soul-smoke-llm'
/** Services the scripted adapter observes through its own context. */
export const inject = ['llm', 'agents', 'commands', 'agentTeams']

/** Register the keyless adapter on the shipped default provider route. */
export function apply(ctx: any): void {
  runtime = ctx
  ctx.llm.registerAdapter(['deepseek-official'], new SoulSmokeAdapter())
  ctx.on('agent/created', ({ agent, signal }: any) => {
    const header = agent?.session?.header
    if (header?.parentSession !== undefined || header?.origin === 'subagent') return
    // Do not block the agent/created event: the orchestrator command is installed
    // by another creation listener. The first Lead model step awaits this promise.
    orchestrateBootstrapPromise = bootstrapOrchestrate(ctx, agent, signal)
  })
}
