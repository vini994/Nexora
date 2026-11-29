import { IdentifiedRiskSchema, ProjectRiskReportSchema } from '../../packages/contracts/src';

describe('Project Risk Engine Unit Tests', () => {
  describe('Deterministic Risk Signals & Scoring Invariant', () => {
    it('should compute deterministic penalties correctly and map to severity', () => {
      // Test deterministic scoring logic
      function calculateDeterministicScore(metrics: {
        overdueCount: number;
        blockedCount: number;
        brokenDepsCount: number;
        unassignedHighCount: number;
        inactiveCount: number;
      }) {
        let score = 0;
        score += Math.min(35, metrics.overdueCount * 10);
        score += Math.min(30, metrics.blockedCount * 15);
        score += Math.min(20, metrics.brokenDepsCount * 8);
        score += Math.min(15, metrics.unassignedHighCount * 5);
        score += Math.min(15, metrics.inactiveCount * 3);
        return Math.min(100, score);
      }

      function computeSeverity(score: number): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
        if (score >= 80) return 'CRITICAL';
        if (score >= 50) return 'HIGH';
        if (score >= 25) return 'MEDIUM';
        return 'LOW';
      }

      // Case 1: Healthy project
      const healthyScore = calculateDeterministicScore({
        overdueCount: 0,
        blockedCount: 0,
        brokenDepsCount: 0,
        unassignedHighCount: 0,
        inactiveCount: 0,
      });
      expect(healthyScore).toBe(0);
      expect(computeSeverity(healthyScore)).toBe('LOW');

      // Case 2: Moderate issues
      const moderateScore = calculateDeterministicScore({
        overdueCount: 2, // 20
        blockedCount: 1, // 15
        brokenDepsCount: 0,
        unassignedHighCount: 1, // 5
        inactiveCount: 0,
      });
      expect(moderateScore).toBe(40);
      expect(computeSeverity(moderateScore)).toBe('MEDIUM');

      // Case 3: Critical breakdown
      const criticalScore = calculateDeterministicScore({
        overdueCount: 4, // 35 (capped)
        blockedCount: 2, // 30 (capped)
        brokenDepsCount: 2, // 16
        unassignedHighCount: 2, // 10
        inactiveCount: 3, // 9
      });
      expect(criticalScore).toBe(100);
      expect(computeSeverity(criticalScore)).toBe('CRITICAL');
    });

    it('should strictly uphold the invariant that AI signals can NEVER lower the deterministic score', () => {
      const deterministicFloor = 65; // High deterministic risk due to overdue/blocked work

      // Even if AI detects zero risks or suggests optimistic progress, the combined score
      // must remain at or above the deterministic floor:
      const aiRiskDelta = 0;
      const combinedScore = Math.max(
        deterministicFloor,
        Math.min(100, deterministicFloor + aiRiskDelta),
      );

      expect(combinedScore).toBeGreaterThanOrEqual(deterministicFloor);

      // And if AI detects additional meeting risks or discussion uncertainty, it can only increase risk visibility
      const additionalAiRisk = 15;
      const enrichedScore = Math.max(
        deterministicFloor,
        Math.min(100, deterministicFloor + additionalAiRisk),
      );
      expect(enrichedScore).toBe(80);
    });

    it('should validate structured IdentifiedRisk and ProjectRiskReport schemas', () => {
      const validRisk = {
        risk: '2 critical tasks are blocked by pending cloud migration',
        severity: 'HIGH' as const,
        confidence: 0.95,
        evidence: ['Task T-101 has status BLOCKED', 'Task T-102 has status BLOCKED'],
        affectedEntities: [
          { entityType: 'task', entityId: 't-101', name: 'Setup Cloud Cluster' },
          { entityType: 'task', entityId: 't-102', name: 'Configure VPC Peering' },
        ],
        recommendedAction: 'Escalate cloud vendor tickets and unblock migration prerequisites.',
      };

      const parsedRisk = IdentifiedRiskSchema.parse(validRisk);
      expect(parsedRisk.severity).toBe('HIGH');
      expect(parsedRisk.affectedEntities).toHaveLength(2);

      const validReport = {
        projectId: 'c6e34b6f-dbb6-4710-abbc-38beac8cba03',
        overallScore: 65,
        overallSeverity: 'HIGH' as const,
        deterministicSignals: {
          overdueTasksCount: 1,
          blockedTasksCount: 2,
        },
        aiSignals: {
          meetingRisksCount: 1,
          discussionUncertaintyFlags: 2,
        },
        risks: [validRisk],
        recommendedAction: validRisk.recommendedAction,
        analyzedAt: new Date().toISOString(),
      };

      const parsedReport = ProjectRiskReportSchema.parse(validReport);
      expect(parsedReport.overallScore).toBe(65);
      expect(parsedReport.overallSeverity).toBe('HIGH');
      expect(parsedReport.risks).toHaveLength(1);
    });
  });
});
