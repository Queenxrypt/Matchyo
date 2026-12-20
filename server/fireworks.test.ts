import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_FIREWORKS_BASE_URL,
  DEFAULT_FIREWORKS_MODEL,
  FireworksClient,
  fireworksClientFromEnv,
  type LlmJsonRequest,
} from './fireworks'

/**
 * Unit tests with fetch fully mocked: request shape, environment defaults and
 * overrides, and every failure mode (status errors, retry policy, timeout,
 * truncation, malformed JSON, empty content, schema rejection). Live
 * behaviour against Fireworks is checked in the step-7 model-quality pass.
 */

const fetchMock = vi.fn()

function makeClient(overrides: Partial<ConstructorParameters<typeof FireworksClient>[0]> = {}) {
  return new FireworksClient({
    apiKey: 'fw_test_key',
    fetchImpl: fetchMock as unknown as typeof fetch,
    timeoutMs: 50,
    maxRetries: 1,
    retryDelayMs: 0,
    ...overrides,
  })
}

const request: LlmJsonRequest = {
  system: 'You extract profiles. Reply in JSON.',
  messages: [
    { role: 'user', content: 'What do you do?' },
    { role: 'assistant', content: 'A question.' },
    { role: 'user', content: 'I build interfaces.' },
  ],
  jsonSchema: { name: 'result', schema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false } },
  maxTokens: 512,
}

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const completion = (content: string, finishReason = 'stop') => ({
  choices: [{ message: { content }, finish_reason: finishReason }],
})

const sentBody = (call = 0): Record<string, unknown> => {
  const init = fetchMock.mock.calls[call]?.[1] as { body?: string } | undefined
  return JSON.parse(init?.body ?? '{}')
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('fireworksClientFromEnv', () => {
  it('returns null when FIREWORKS_API_KEY is not set', () => {
    expect(fireworksClientFromEnv({})).toBeNull()
    expect(fireworksClientFromEnv({ FIREWORKS_API_KEY: '   ' })).toBeNull()
  })

  it('uses the default model and base URL, overridable by environment', () => {
    // Configuration only: no request is made (the factory uses the real fetch).
    const plain = fireworksClientFromEnv({ FIREWORKS_API_KEY: 'fw_k' }) as FireworksClient
    expect(plain).not.toBeNull()
    expect(plain.config.model).toBe(DEFAULT_FIREWORKS_MODEL)
    expect(plain.config.baseUrl).toBe(DEFAULT_FIREWORKS_BASE_URL)
    expect(plain.config.apiKey).toBe('fw_k')

    const overridden = fireworksClientFromEnv({
      FIREWORKS_API_KEY: 'fw_k',
      FIREWORKS_MODEL: 'accounts/fireworks/models/other',
      FIREWORKS_BASE_URL: 'https://example.test/v1',
    }) as FireworksClient
    expect(overridden.config.model).toBe('accounts/fireworks/models/other')
    expect(overridden.config.baseUrl).toBe('https://example.test/v1')
  })
})

describe('request shape', () => {
  it('sends the bearer key, system prompt, conversation, schema and token limit', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, completion('{"a":"x"}')))
    const result = await makeClient().completeJson(request, (v) =>
      typeof (v as { a?: unknown })?.a === 'string' ? { a: (v as { a: string }).a } : null,
    )
    expect(result).toEqual({ ok: true, value: { a: 'x' } })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${DEFAULT_FIREWORKS_BASE_URL}/chat/completions`)
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer fw_test_key')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(init.method).toBe('POST')

    const body = sentBody()
    expect(body.model).toBe(DEFAULT_FIREWORKS_MODEL)
    expect(body.max_tokens).toBe(512)
    expect(body.messages).toEqual([
      { role: 'system', content: request.system },
      ...request.messages,
    ])
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'result', schema: request.jsonSchema.schema },
    })
  })
})

describe('failures and retries', () => {
  it('retries a 500 once and then succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }))
      .mockResolvedValueOnce(jsonResponse(200, completion('{"a":"x"}')))
    const result = await makeClient().completeJson(request, (v) =>
      typeof (v as { a?: unknown })?.a === 'string' ? { a: (v as { a: string }).a } : null,
    )
    expect(result).toEqual({ ok: true, value: { a: 'x' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries a 429 once and reports the api error when it persists', async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { error: 'slow down' }))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'api', status: 429 } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not retry a 400', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { error: 'bad request' }))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'api', status: 400 } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retries a network failure once and reports it when it persists', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'network' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports a timeout without retrying', async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          ;(init as { signal?: AbortSignal }).signal?.addEventListener('abort', () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          })
        }),
    )
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'timeout' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports truncated output (finish_reason length) without retrying', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, completion('{"a":"x"', 'length')))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'truncated' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports empty content without retrying', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { choices: [{ message: { content: null } }] }))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'empty_content' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retries malformed model JSON once and reports invalid_json when it persists', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, completion('not json at all')))
      .mockResolvedValueOnce(jsonResponse(200, completion('still not json')))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'invalid_json' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries a validator rejection once and reports schema_rejected when it persists', async () => {
    // Two distinct Response objects: a Response body can only be read once.
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, completion('{"a":42}')))
      .mockResolvedValueOnce(jsonResponse(200, completion('{"a":42}')))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'schema_rejected' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('succeeds on the retry after a validator rejection', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, completion('{"a":42}')))
      .mockResolvedValueOnce(jsonResponse(200, completion('{"a":"fixed"}')))
    const result = await makeClient().completeJson(request, (v) =>
      typeof (v as { a?: unknown })?.a === 'string' ? { a: (v as { a: string }).a } : null,
    )
    expect(result).toEqual({ ok: true, value: { a: 'fixed' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports a non-JSON HTTP body as invalid_json', async () => {
    fetchMock.mockResolvedValue(new Response('gateway said no', { status: 200 }))
    const result = await makeClient().completeJson(request, () => null)
    expect(result).toEqual({ ok: false, error: { kind: 'invalid_json' } })
  })
})
