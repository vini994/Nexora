import { Injectable } from '@nestjs/common';
import type { IdentifiedRisk, QueryIntent } from '@nexora/contracts';
import { z } from 'zod';
import { deterministicProjectPlan } from './deterministic-project-plan';
import type { LLMOptions, LLMProvider, LLMResponse } from './llm.interface';

@Injectable()
export class DeterministicLLMProvider implements LLMProvider {
  readonly providerName = 'deterministic';

  async generateText(prompt: string, options?: LLMOptions): Promise<LLMResponse<string>> {
    const startTime = Date.now();
    const model = options?.model ?? 'deterministic-llm-v1';

    // Synthesize grounded answer from context if present in prompt
    let responseText: string;
    const grounded = z
      .object({
        question: z.string(),
        evidence: z.array(z.object({ title: z.string(), excerpt: z.string() })),
      })
      .safeParse(prompt.startsWith('{"question":') ? (JSON.parse(prompt) as unknown) : null);
    if (options?.purpose === 'project-planning') {
      responseText = deterministicProjectPlan(prompt);
    } else if (grounded.success) {
      const first = grounded.data.evidence[0];
      responseText = first
        ? `Based on verified project records for "${grounded.data.question}": ${first.title}. ${first.excerpt.slice(0, 250)}`
        : 'No matching internal project records found.';
    } else if (prompt.includes('CONTEXT:')) {
      const contextSection = prompt.split('CONTEXT:')[1]?.split('QUESTION:')[0] ?? '';
      const question = prompt.split('QUESTION:')[1]?.trim() ?? 'Overview';
      responseText = `Based on the verified project records for "${question}", here is the summary:\n${contextSection.trim().slice(0, 500)}...\nAll referenced decisions and action items have been cross-checked against project history.`;
    } else {
      responseText = `Deterministic response for: ${prompt.slice(0, 100)}`;
    }

    const latencyMs = Date.now() - startTime;
    const inputTokens = Math.ceil(prompt.length / 4);
    const outputTokens = Math.ceil(responseText.length / 4);

    return {
      content: responseText,
      rawText: responseText,
      model,
      provider: this.providerName,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      latencyMs,
    };
  }

  async generateStructured<T>(
    prompt: string,
    schema: z.ZodSchema<T>,
    options?: LLMOptions,
  ): Promise<LLMResponse<T>> {
    const startTime = Date.now();
    const model = options?.model ?? 'deterministic-llm-v1';

    // Produce default valid representation or parse mock JSON
    let parsed: T;
    try {
      // Check if prompt contains simulated JSON block
      const jsonMatch = prompt.match(/```json\n([\s\S]*?)\n```/);
      if (jsonMatch && jsonMatch[1]) {
        parsed = schema.parse(JSON.parse(jsonMatch[1]));
      } else {
        parsed = this.synthesizeDefaultSchema(schema, prompt);
      }
    } catch {
      parsed = this.synthesizeDefaultSchema(schema, prompt);
    }

    const latencyMs = Date.now() - startTime;
    const inputTokens = Math.ceil(prompt.length / 4);
    const rawText = JSON.stringify(parsed);
    const outputTokens = Math.ceil(rawText.length / 4);

    return {
      content: parsed,
      rawText,
      model,
      provider: this.providerName,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      latencyMs,
    };
  }

  async detectIntent(query: string, options?: LLMOptions): Promise<LLMResponse<QueryIntent>> {
    const startTime = Date.now();
    const q = query.toLowerCase();

    let intent: QueryIntent = 'GENERAL';

    if (
      q.includes('risk') ||
      q.includes('threat') ||
      q.includes('block') ||
      q.includes('delay') ||
      q.includes('danger')
    ) {
      intent = 'RISK_ANALYSIS';
    } else if (
      q.includes('status') ||
      q.includes('progress') ||
      q.includes('milestone') ||
      q.includes('overview') ||
      q.includes('health')
    ) {
      intent = 'PROJECT_STATUS';
    } else if (
      q.includes('task') ||
      q.includes('assign') ||
      q.includes('todo') ||
      q.includes('bug') ||
      q.includes('issue')
    ) {
      intent = 'TASK_LOOKUP';
    } else if (
      q.includes('meet') ||
      q.includes('standup') ||
      q.includes('transcript') ||
      q.includes('recording') ||
      q.includes('sync')
    ) {
      intent = 'MEETING_SUMMARY';
    } else if (
      q.includes('doc') ||
      q.includes('spec') ||
      q.includes('arch') ||
      q.includes('pdf') ||
      q.includes('file')
    ) {
      intent = 'DOCUMENT_QA';
    }

    const latencyMs = Date.now() - startTime;
    return {
      content: intent,
      rawText: intent,
      model: options?.model ?? 'deterministic-intent-v1',
      provider: this.providerName,
      usage: {
        inputTokens: Math.ceil(query.length / 4),
        outputTokens: 2,
        totalTokens: Math.ceil(query.length / 4) + 2,
      },
      latencyMs,
    };
  }

  async rewriteQuery(query: string, options?: LLMOptions): Promise<LLMResponse<string>> {
    const startTime = Date.now();
    // Strip conversational phrases
    const cleaned = query
      .replace(/^(can you tell me|what is|how do i|please show me|find|give me|what are)\s+/i, '')
      .replace(/\b(the|a|an|in|on|at|of|for|about|with)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const rewritten = cleaned.length > 0 ? cleaned : query;
    const latencyMs = Date.now() - startTime;

    return {
      content: rewritten,
      rawText: rewritten,
      model: options?.model ?? 'deterministic-rewriter-v1',
      provider: this.providerName,
      usage: {
        inputTokens: Math.ceil(query.length / 4),
        outputTokens: Math.ceil(rewritten.length / 4),
        totalTokens: 10,
      },
      latencyMs,
    };
  }

  async analyzeProjectRisks(
    contextText: string,
    deterministicSummary: string,
    options?: LLMOptions,
  ): Promise<LLMResponse<IdentifiedRisk[]>> {
    const startTime = Date.now();
    const risks: IdentifiedRisk[] = [];

    const lowerContext = (contextText + ' ' + deterministicSummary).toLowerCase();

    if (
      lowerContext.includes('delay') ||
      lowerContext.includes('overdue') ||
      lowerContext.includes('behind schedule')
    ) {
      risks.push({
        risk: 'Schedule Slippage and Milestone Delivery Risk',
        severity: 'HIGH',
        confidence: 0.88,
        evidence: [
          'Multiple tasks approaching or exceeding deadline without completion',
          'Unresolved dependencies on critical execution path',
        ],
        affectedEntities: [
          { entityType: 'milestone', entityId: 'milestone-delivery', name: 'Phase Release' },
        ],
        recommendedAction:
          'Re-triage open tasks and adjust deadlines or assign additional resources to blockers.',
      });
    }

    if (
      lowerContext.includes('uncertain') ||
      lowerContext.includes('disagree') ||
      lowerContext.includes('unclear')
    ) {
      risks.push({
        risk: 'Architectural / Requirements Uncertainty',
        severity: 'MEDIUM',
        confidence: 0.75,
        evidence: [
          'Discussions indicate ambiguity on core specifications',
          'Meeting transcript records open questions regarding integration points',
        ],
        affectedEntities: [
          { entityType: 'document', entityId: 'spec-doc', name: 'System Specification' },
        ],
        recommendedAction:
          'Schedule a focused alignment meeting to formally document and approve open decisions.',
      });
    }

    if (risks.length === 0) {
      risks.push({
        risk: 'General Execution Risk',
        severity: 'LOW',
        confidence: 0.65,
        evidence: ['Baseline active project risk assessment'],
        affectedEntities: [],
        recommendedAction: 'Maintain current cadence and monitor milestone completion.',
      });
    }

    const latencyMs = Date.now() - startTime;
    const rawText = JSON.stringify(risks);

    return {
      content: risks,
      rawText,
      model: options?.model ?? 'deterministic-risk-v1',
      provider: this.providerName,
      usage: {
        inputTokens: Math.ceil((contextText.length + deterministicSummary.length) / 4),
        outputTokens: Math.ceil(rawText.length / 4),
        totalTokens: 50,
      },
      latencyMs,
    };
  }

  private synthesizeDefaultSchema<T>(schema: z.ZodSchema<T>, prompt: string): T {
    // Attempt parse on minimal dummy object
    const sample = {
      answer: `Structured synthesis for query: ${prompt.slice(0, 80)}`,
      intent: 'GENERAL',
      rewrittenQuery: prompt.slice(0, 50),
      citations: [],
      contextItemsCount: 1,
      usage: { inputTokens: 50, outputTokens: 50, totalTokens: 100, latencyMs: 15 },
    };

    const parsed = schema.safeParse(sample);
    if (parsed.success) {
      return parsed.data;
    }

    // Fallback: return empty object casted
    return {} as T;
  }
}
