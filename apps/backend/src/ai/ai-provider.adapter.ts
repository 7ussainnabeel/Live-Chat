import { Injectable } from '@nestjs/common';
import { AIProviderType } from '@livechat/shared';

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletionResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
}

@Injectable()
export class AiProviderAdapter {
  async generateCompletion(params: {
    providerType: string;
    apiKey: string;
    baseUrl?: string | null;
    modelName: string;
    messages: ChatMessageInput[];
    temperature: number;
    maxTokens: number;
    timeoutMs: number;
  }): Promise<LlmCompletionResult> {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs || 30000);

    try {
      switch (params.providerType) {
        case AIProviderType.ANTHROPIC:
          return await this.callAnthropic(params, controller.signal, start);
        case AIProviderType.GEMINI:
          return await this.callGemini(params, controller.signal, start);
        case AIProviderType.OLLAMA:
          return await this.callOllama(params, controller.signal, start);
        case AIProviderType.OPENAI:
        case AIProviderType.OPENROUTER:
        case AIProviderType.CUSTOM_OPENAI:
        default:
          return await this.callOpenAiCompatible(params, controller.signal, start);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private async callOpenAiCompatible(
    params: {
      providerType: string;
      apiKey: string;
      baseUrl?: string | null;
      modelName: string;
      messages: ChatMessageInput[];
      temperature: number;
      maxTokens: number;
    },
    signal: AbortSignal,
    start: number,
  ): Promise<LlmCompletionResult> {
    const defaultUrl =
      params.providerType === AIProviderType.OPENROUTER
        ? 'https://openrouter.ai/api/v1'
        : 'https://api.openai.com/v1';
    const base = (params.baseUrl || defaultUrl).replace(/\/$/, '');

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.modelName,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
      }),
    });

    if (!res.ok) {
      throw new Error(`Provider ${params.providerType} error ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content || '';
    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: data.usage?.total_tokens ?? promptTokens + completionTokens,
      latencyMs: Date.now() - start,
    };
  }

  private async callAnthropic(
    params: {
      apiKey: string;
      baseUrl?: string | null;
      modelName: string;
      messages: ChatMessageInput[];
      temperature: number;
      maxTokens: number;
    },
    signal: AbortSignal,
    start: number,
  ): Promise<LlmCompletionResult> {
    const base = (params.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
    const systemMsg = params.messages.find((m) => m.role === 'system')?.content || '';
    const chatMsgs = params.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.modelName,
        system: systemMsg,
        messages: chatMsgs,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
      }),
    });
    if (!res.ok) {
      throw new Error(`Anthropic error ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const promptTokens = data.usage?.input_tokens ?? 0;
    const completionTokens = data.usage?.output_tokens ?? 0;
    return {
      text: data.content?.[0]?.text || '',
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      latencyMs: Date.now() - start,
    };
  }

  private async callGemini(
    params: {
      apiKey: string;
      baseUrl?: string | null;
      modelName: string;
      messages: ChatMessageInput[];
      temperature: number;
      maxTokens: number;
    },
    signal: AbortSignal,
    start: number,
  ): Promise<LlmCompletionResult> {
    const base = (params.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const cleanModel = params.modelName.trim().replace(/^models\//i, '');
    const systemMsg = params.messages.find((m) => m.role === 'system')?.content;
    const contents = params.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const res = await fetch(
      `${base}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
      {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: systemMsg ? { parts: [{ text: systemMsg }] } : undefined,
          contents,
          generationConfig: {
            temperature: params.temperature,
            maxOutputTokens: params.maxTokens,
          },
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Gemini error ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    };
    const parts = data.candidates?.[0]?.content?.parts || [];
    const text =
      parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim() ||
      parts
        .map((p) => p.text || '')
        .join('')
        .trim();
    const promptTokens = data.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: data.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      latencyMs: Date.now() - start,
    };
  }

  private async callOllama(
    params: {
      baseUrl?: string | null;
      modelName: string;
      messages: ChatMessageInput[];
      temperature: number;
    },
    signal: AbortSignal,
    start: number,
  ): Promise<LlmCompletionResult> {
    const base = (params.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: params.modelName,
        messages: params.messages,
        stream: false,
        options: { temperature: params.temperature },
      }),
    });
    if (!res.ok) {
      throw new Error(`Ollama error ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const promptTokens = data.prompt_eval_count ?? 0;
    const completionTokens = data.eval_count ?? 0;
    return {
      text: data.message?.content || '',
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      latencyMs: Date.now() - start,
    };
  }
}
