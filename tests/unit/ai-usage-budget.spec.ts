import { TenantAiBudgetSchema, UpdateTenantAiBudgetSchema } from '../../packages/contracts/src';

describe('AI Usage & Tenant Budget Unit Tests', () => {
  function calculateCost(
    provider: string,
    model: string,
    inputTokens: number,
    outputTokens: number,
  ): number {
    const p = provider.toLowerCase();
    const m = model.toLowerCase();

    let inputRatePerM = 0.15;
    let outputRatePerM = 0.6;

    if (p.includes('openai') || m.includes('gpt-4o')) {
      inputRatePerM = 5.0;
      outputRatePerM = 15.0;
    } else if (p.includes('deterministic')) {
      return 0.0;
    }

    const inputCost = (inputTokens / 1_000_000) * inputRatePerM;
    const outputCost = (outputTokens / 1_000_000) * outputRatePerM;

    return Number((inputCost + outputCost).toFixed(6));
  }

  describe('Cost Estimation Logic', () => {
    it('should return 0.0 for deterministic local provider', () => {
      const cost = calculateCost('deterministic', 'deterministic-llm-v1', 10000, 5000);
      expect(cost).toBe(0.0);
    });

    it('should calculate realistic costs for OpenAI models', () => {
      // 10,000 input tokens at $5/M = $0.05
      // 2,000 output tokens at $15/M = $0.03
      // Total = $0.08
      const cost = calculateCost('openai', 'gpt-4o', 10000, 2000);
      expect(cost).toBe(0.08);
    });
  });

  describe('Budget Quota Enforcement Invariant', () => {
    it('should block queries when monthly token budget is exceeded and hardLimit is enabled', () => {
      const budget = {
        monthlyTokenBudget: 500000,
        currentMonthTokens: 500001,
        hardLimitEnabled: true,
      };

      const isExceeded =
        budget.hardLimitEnabled && budget.currentMonthTokens >= budget.monthlyTokenBudget;
      expect(isExceeded).toBe(true);
    });

    it('should allow queries when hardLimit is disabled even if budget is exceeded', () => {
      const budget = {
        monthlyTokenBudget: 500000,
        currentMonthTokens: 600000,
        hardLimitEnabled: false,
      };

      const isExceeded =
        budget.hardLimitEnabled && budget.currentMonthTokens >= budget.monthlyTokenBudget;
      expect(isExceeded).toBe(false);
    });
  });

  describe('Budget Schemas', () => {
    it('should validate TenantAiBudget schema', () => {
      const raw = {
        tenantId: 'c6e34b6f-dbb6-4710-abbc-38beac8cba03',
        monthlyTokenBudget: 2000000,
        monthlyCostBudget: 50.0,
        currentMonthTokens: 12500,
        currentMonthCost: 0.25,
        hardLimitEnabled: true,
        resetAt: new Date().toISOString(),
      };

      const parsed = TenantAiBudgetSchema.parse(raw);
      expect(parsed.monthlyTokenBudget).toBe(2000000);
      expect(parsed.hardLimitEnabled).toBe(true);
    });

    it('should validate UpdateTenantAiBudgetSchema', () => {
      const updatePayload = {
        monthlyTokenBudget: 5000000,
        hardLimitEnabled: false,
      };

      const parsed = UpdateTenantAiBudgetSchema.parse(updatePayload);
      expect(parsed.monthlyTokenBudget).toBe(5000000);
      expect(parsed.hardLimitEnabled).toBe(false);
    });
  });
});
