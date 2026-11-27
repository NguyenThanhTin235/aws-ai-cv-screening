import { z } from 'zod';

export const CriterionScoreSchema = z
  .object({
    score: z.number().min(0),
    maxScore: z.number().positive(),
    analysis: z.string().min(10)
  })
  .refine((c) => c.score <= c.maxScore, {
    message: 'score cannot exceed maxScore'
  });

export const MatchLevelSchema = z.enum(['STRONG_MATCH', 'POTENTIAL_MATCH', 'NOT_MATCH']);
export type MatchLevel = z.infer<typeof MatchLevelSchema>;

export const AIEvaluationSchema = z
  .object({
    totalScore: z.number().min(0).max(100),
    matchLevel: MatchLevelSchema,
    criteriaScores: z.object({
      technicalSkills: CriterionScoreSchema.refine((c) => c.maxScore === 40, {
        message: 'Technical skills maxScore must be 40'
      }),
      workExperience: CriterionScoreSchema.refine((c) => c.maxScore === 30, {
        message: 'Work experience maxScore must be 30'
      }),
      educationCertifications: CriterionScoreSchema.refine((c) => c.maxScore === 15, {
        message: 'Education maxScore must be 15'
      }),
      softSkillsPresentation: CriterionScoreSchema.refine((c) => c.maxScore === 15, {
        message: 'Soft skills maxScore must be 15'
      })
    }),
    keyStrengths: z.array(z.string()).min(1).max(5),
    areasForImprovement: z.array(z.string()).min(1).max(5),
    executiveSummary: z.string().min(20).max(1000),
    suggestedInterviewQuestions: z.array(z.string()).min(2).max(5)
  })
  .refine(
    (data) => {
      const sum =
        data.criteriaScores.technicalSkills.score +
        data.criteriaScores.workExperience.score +
        data.criteriaScores.educationCertifications.score +
        data.criteriaScores.softSkillsPresentation.score;
      return Math.abs(data.totalScore - sum) < 0.001;
    },
    {
      message: 'totalScore must equal the exact sum of all 4 criteria scores'
    }
  )
  .refine(
    (data) => {
      if (data.totalScore >= 80 && data.matchLevel !== 'STRONG_MATCH') return false;
      if (data.totalScore >= 60 && data.totalScore < 80 && data.matchLevel !== 'POTENTIAL_MATCH') return false;
      if (data.totalScore < 60 && data.matchLevel !== 'NOT_MATCH') return false;
      return true;
    },
    {
      message: 'matchLevel does not align with totalScore threshold'
    }
  );

export type AIEvaluationResult = z.infer<typeof AIEvaluationSchema>;

export const TalentRediscoverySchema = z.object({
  recommendations: z
    .array(
      z.object({
        candidateId: z.string().min(1),
        candidateName: z.string().min(1),
        rediscoveryMatchScore: z.number().min(0).max(100),
        matchReason: z.string().min(10),
        recommendedAction: z.string().min(5)
      })
    )
    .max(5)
});

export type TalentRediscoveryResult = z.infer<typeof TalentRediscoverySchema>;

/**
 * Zero-pad integer score (0-100) to 3 digits for DynamoDB GSI1SK lexicographical sorting.
 */
export function padScore(score: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return String(clamped).padStart(3, '0');
}

export function computeMatchLevel(score: number): MatchLevel {
  if (score >= 80) return 'STRONG_MATCH';
  if (score >= 60) return 'POTENTIAL_MATCH';
  return 'NOT_MATCH';
}
