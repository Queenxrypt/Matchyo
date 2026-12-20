/**
 * Server-side Fireworks AI adapter.
 *
 * The only place FIREWORKS_API_KEY is read. Never import this module from
 * src/ browser code; the api/ functions are its only consumers.
 *
 * OpenAI-compatible Chat Completions endpoint with JSON-schema-constrained
 * output (response_format json_schema), verified against
 * https://api.fireworks.ai/inference/v1.
 *
 * Model output is never trusted: callers pass a validator, and a response that
 * fails it (or is truncated, empty or not JSON) is reported as a failure.
 */

export type LlmMessage = { role: 'user' | 'assistant'; content: string }

export type LlmJsonRequest = {
  /** System prompt describing the task and instructing JSON output. */
  system: string
  /** The conversation so far, in order. */
  messages: LlmMessage[]
  /** JSON schema the response must satisfy (sent via response_format). */
  jsonSchema: { name: string; schema: Record<string, unknown> }
  maxTokens: number
}

/**
 * Content-free facts about a failed provider call, safe to log. Never holds
 * the API key, headers, prompt, messages, model output or provider error
 * messages (which can echo request text) — only codes, counts and flags.
 */
export type LlmDiagnostics = {
  /** Model id the request was sent to. */
  model: string
  /** 1-based attempt number that produced this outcome (retries increase it). */
  attempt: number
  /** HTTP status returned by the provider, when a response arrived. */
  status?: number
  /** Provider error `type` / `code` from an error body, when safe-looking tokens. */
  providerErrorType?: string
  providerErrorCode?: string
  /** choices[0].finish_reason, when present. */
  finishReason?: string
  /** Character length of choices[0].message.content (0 when missing). */
  contentLength?: number
  /** Whether the response carried reasoning_content (reasoning models). */
  hasReasoningContent?: boolean
  /** Token usage reported by the provider. */
  promptTokens?: number
  completionTokens?: number
  reasoningTokens?: number
  /** Error class name for network failures (e.g. "TypeError"). */
  errorName?: string
}

type LlmErrorKind =
  /** FIREWORKS_API_KEY is not configured in the environment. */
  | { kind: 'not_configured' }
  /** The request exceeded its timeout. Not retried. */
  | { kind: 'timeout' }
  /** The request could not be delivered. Retried once. */
  | { kind: 'network' }
  /** Fireworks answered with an error status. Retried only on 429/5xx. */
  | { kind: 'api'; status: number }
  /** The response carried no usable content. Not retried. */
  | { kind: 'empty_content' }
  /** The response body or the model's content was not valid JSON. Retried once. */
  | { kind: 'invalid_json' }
  /** finish_reason was "length": output was cut off by the token limit. Not retried. */
  | { kind: 'truncated' }
  /** The model's JSON parsed but failed the caller's validator. Retried once. */
  | { kind: 'schema_rejected' }

export type LlmError = LlmErrorKind & { diagnostics?: LlmDiagnostics }

export type LlmCompletion<T> = { ok: true; value: T } | { ok: false; error: LlmError }

/**
 * Provider-independent structured-output interface. The interview endpoints
 * depend on this, not on Fireworks, so the provider can be changed later by
 * writing one new implementation.
 */
export interface LlmClient {
  completeJson<T>(
    request: LlmJsonRequest,
    validate: (value: unknown) => T | null,
  ): Promise<LlmCompletion<T>>
}

export const DEFAULT_FIREWORKS_MODEL = 'accounts/fireworks/models/deepseek-v4p1-flash'
export const DEFAULT_FIREWORKS_BASE_URL = 'https://api.fireworks.ai/inference/v1'

const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_MAX_RETRIES = 1
const DEFAULT_RETRY_DELAY_MS = 500

export type FireworksConfig = {
  apiKey: string
  model: string
  baseUrl: string
  timeoutMs: number
  maxRetries: number
  retryDelayMs: number
  fetchImpl: typeof fetch
}

/** Builds a client from environment variables; null when no API key is set. */
export function fireworksClientFromEnv(env: NodeJS.ProcessEnv = process.env): LlmClient | null {
  const apiKey = env.FIREWORKS_API_KEY?.trim()
  if (!apiKey) return null
  return new FireworksClient({
    apiKey,
    model: env.FIREWORKS_MODEL?.trim() || DEFAULT_FIREWORKS_MODEL,
    baseUrl: env.FIREWORKS_BASE_URL?.trim() || DEFAULT_FIREWORKS_BASE_URL,
  })
}

function retryableError(error: LlmError): boolean {
  switch (error.kind) {
    case 'network':
    case 'invalid_json':
    case 'schema_rejected':
      return true
    case 'api':
      return error.status === 429 || error.status >= 500
    case 'not_configured':
    case 'timeout':
    case 'empty_content':
    case 'truncated':
      return false
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** Provider codes are only kept when they look like identifiers, never free text. */
const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/

function safeToken(value: unknown): string | undefined {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && SAFE_TOKEN.test(text) ? text : undefined
}

function safeCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * Flattens an LlmError into log-safe primitive fields: the failure kind plus
 * its diagnostics. Contains no prompt, content, key or personal data.
 */
export function describeLlmError(error: LlmError): Record<string, string | number | boolean> {
  const fields: Record<string, string | number | boolean> = { kind: error.kind }
  if (error.kind === 'api') fields.status = error.status
  for (const [key, value] of Object.entries(error.diagnostics ?? {})) {
    if (value !== undefined) fields[key] = value
  }
  return fields
}

type ChatCompletionBody = {
  choices?: Array<{
    message?: { content?: unknown; reasoning_content?: unknown }
    finish_reason?: unknown
  }>
  usage?: {
    prompt_tokens?: unknown
    completion_tokens?: unknown
    completion_tokens_details?: { reasoning_tokens?: unknown }
  }
}

type TransportResult =
  | { ok: true; content: string; finishReason: string | null; diagnostics: LlmDiagnostics }
  | { ok: false; error: LlmError }

export class FireworksClient implements LlmClient {
  readonly config: FireworksConfig

  constructor(config: Partial<FireworksConfig> & { apiKey: string }) {
    this.config = {
      model: DEFAULT_FIREWORKS_MODEL,
      baseUrl: DEFAULT_FIREWORKS_BASE_URL,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxRetries: DEFAULT_MAX_RETRIES,
      retryDelayMs: DEFAULT_RETRY_DELAY_MS,
      fetchImpl: fetch,
      ...config,
    }
  }

  async completeJson<T>(
    request: LlmJsonRequest,
    validate: (value: unknown) => T | null,
  ): Promise<LlmCompletion<T>> {
    // maxRetries is the number of retries, so the loop runs maxRetries + 1 times.
    let last: LlmCompletion<T> = { ok: false, error: { kind: 'api', status: 0 } }
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) await delay(this.config.retryDelayMs)
      const transport = await this.transport(request, attempt + 1)
      if (transport.ok) {
        const outcome = this.parseAndValidate(transport.content, transport.diagnostics, validate)
        if (outcome.ok || !retryableError(outcome.error)) return outcome
        last = outcome
      } else {
        if (!retryableError(transport.error)) return { ok: false, error: transport.error }
        last = { ok: false, error: transport.error }
      }
    }
    return last
  }

  /** One HTTP attempt: delivers the response content, or a transport error. */
  private async transport(request: LlmJsonRequest, attempt: number): Promise<TransportResult> {
    const diagnostics: LlmDiagnostics = { model: this.config.model, attempt }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    try {
      const response = await this.config.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.model,
          max_tokens: request.maxTokens,
          messages: [{ role: 'system', content: request.system }, ...request.messages],
          response_format: {
            type: 'json_schema',
            json_schema: { name: request.jsonSchema.name, schema: request.jsonSchema.schema },
          },
        }),
        signal: controller.signal,
      })
      diagnostics.status = response.status
      if (!response.ok) {
        // Keep only identifier-like error type/code; never the message, which
        // can echo request content.
        const errorBody = (await response.json().catch(() => null)) as { error?: unknown } | null
        const providerError = errorBody?.error
        if (typeof providerError === 'object' && providerError !== null) {
          const { type, code } = providerError as { type?: unknown; code?: unknown }
          diagnostics.providerErrorType = safeToken(type)
          diagnostics.providerErrorCode = safeToken(code)
        }
        return { ok: false, error: { kind: 'api', status: response.status, diagnostics } }
      }
      let body: ChatCompletionBody
      try {
        body = (await response.json()) as ChatCompletionBody
      } catch {
        return { ok: false, error: { kind: 'invalid_json', diagnostics } }
      }
      const choice = body.choices?.[0]
      const content = choice?.message?.content
      const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : null
      if (finishReason !== null) diagnostics.finishReason = safeToken(finishReason) ?? 'unrecognised'
      diagnostics.contentLength = typeof content === 'string' ? content.length : 0
      const reasoning = choice?.message?.reasoning_content
      diagnostics.hasReasoningContent = typeof reasoning === 'string' && reasoning.length > 0
      diagnostics.promptTokens = safeCount(body.usage?.prompt_tokens)
      diagnostics.completionTokens = safeCount(body.usage?.completion_tokens)
      diagnostics.reasoningTokens = safeCount(body.usage?.completion_tokens_details?.reasoning_tokens)

      // Token-limit cut-offs are classified first: a reasoning model can spend
      // the whole budget on reasoning and return empty content, which must be
      // reported as truncation rather than as an empty response.
      if (finishReason === 'length') {
        return { ok: false, error: { kind: 'truncated', diagnostics } }
      }
      if (typeof content !== 'string' || content.trim() === '') {
        return { ok: false, error: { kind: 'empty_content', diagnostics } }
      }
      return { ok: true, content, finishReason, diagnostics }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { ok: false, error: { kind: 'timeout', diagnostics } }
      }
      diagnostics.errorName = error instanceof Error ? safeToken(error.name) : undefined
      return { ok: false, error: { kind: 'network', diagnostics } }
    } finally {
      clearTimeout(timer)
    }
  }

  /** Turns raw content into a validated value; never trusts the model. */
  private parseAndValidate<T>(
    content: string,
    diagnostics: LlmDiagnostics,
    validate: (value: unknown) => T | null,
  ): LlmCompletion<T> {
    let parsed: unknown
    try {
      parsed = JSON.parse(content)
    } catch {
      return { ok: false, error: { kind: 'invalid_json', diagnostics } }
    }
    const value = validate(parsed)
    if (value === null) return { ok: false, error: { kind: 'schema_rejected', diagnostics } }
    return { ok: true, value }
  }
}
