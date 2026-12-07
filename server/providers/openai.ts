import { z } from 'zod';
import { AppError } from '../security.ts';
import { boundedJson, providerError } from './http.ts';
import type { ModelProvider, ModelRequest, ModelOutput } from './contracts.ts';
const schema = z.object({
  id: z.string(),
  status: z.string(),
  output: z.array(z.record(z.string(), z.unknown())),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }).nullable().optional(),
});
const callSchema = z.object({
  type: z.literal('function_call'),
  call_id: z.string(),
  name: z.string(),
  arguments: z.string().max(5000),
});
export class OpenAI implements ModelProvider {
  constructor(
    private key?: string,
    public fetcher: typeof fetch = fetch,
  ) {}
  async respond(input: ModelRequest): Promise<ModelOutput> {
    const key = this.key || process.env.OPENAI_API_KEY;
    if (!key || !input.model)
      throw new AppError(503, 'OpenAI and both model names must be configured.', 'NOT_CONFIGURED');
    let response: Response;
    try {
      response = await this.fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(22000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: input.model,
          store: false,
          include: ['reasoning.encrypted_content'],
          instructions: input.instructions,
          input: input.input,
          max_output_tokens: Math.max(128, Math.min(5000, input.maxOutputTokens)),
          text: {
            format: {
              type: 'json_schema',
              name: input.schemaName,
              strict: true,
              schema: input.schema,
            },
          },
          ...(input.tools?.length
            ? {
                tools: input.tools,
                parallel_tool_calls: false,
                tool_choice: input.allowTools === false ? 'none' : 'auto',
              }
            : {}),
        }),
      });
    } catch {
      throw new AppError(
        502,
        'OpenAI did not return a confirmed response. The request will not be silently duplicated.',
        'MODEL_AMBIGUOUS',
      );
    }
    if (!response.ok) providerError(response.status, 'OpenAI');
    const raw = schema.parse(await boundedJson(response));
    const calls: ModelOutput['calls'] = [];
    let text = '',
      refusal = false;
    for (const item of raw.output) {
      if (item.type === 'function_call') {
        const call = callSchema.parse(item);
        calls.push({ id: call.call_id, name: call.name, arguments: call.arguments });
      }
      if (item.type === 'message' && Array.isArray(item.content))
        for (const part of item.content) {
          if (part && typeof part === 'object') {
            if (part.type === 'output_text' && typeof part.text === 'string') text += part.text;
            if (part.type === 'refusal') refusal = true;
          }
        }
    }
    return {
      id: raw.id,
      status:
        raw.status === 'completed'
          ? 'completed'
          : raw.status === 'incomplete'
            ? 'incomplete'
            : 'failed',
      text,
      calls,
      replay: raw.output,
      refusal,
      usage: {
        inputTokens: raw.usage?.input_tokens ?? null,
        outputTokens: raw.usage?.output_tokens ?? null,
        credits: null,
      },
    };
  }
}
export const languageModel = new OpenAI();
