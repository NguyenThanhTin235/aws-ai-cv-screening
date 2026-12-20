import { z } from 'zod';

export const CvBulletSchema = z.object({
  blockId: z.string().min(1),
  text: z.string().min(1)
});

export const CvWorkExperienceItemSchema = z.object({
  itemId: z.string().min(1),
  company: z.string().min(1),
  role: z.string().min(1),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  isCurrent: z.boolean().optional(),
  location: z.string().optional(),
  bullets: z.array(CvBulletSchema)
});

export const CvProjectItemSchema = z.object({
  itemId: z.string().min(1),
  name: z.string().min(1),
  role: z.string().optional(),
  period: z.string().optional(),
  techStack: z.array(z.string()).default([]),
  bullets: z.array(CvBulletSchema)
});

export const CvSkillGroupSchema = z.object({
  groupId: z.string().min(1),
  category: z.string().min(1),
  items: z.array(z.string())
});

export const CvEducationItemSchema = z.object({
  itemId: z.string().min(1),
  institution: z.string().min(1),
  degree: z.string().min(1),
  major: z.string().optional(),
  graduationYear: z.string().optional(),
  gpa: z.string().optional()
});

export const CvCertificationItemSchema = z.object({
  itemId: z.string().min(1),
  name: z.string().min(1),
  issuer: z.string().min(1),
  issueDate: z.string().optional(),
  credentialId: z.string().optional()
});

export const StructuredCvDocumentSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  language: z.enum(['vi', 'en', 'mixed']).default('vi'),
  personalInfo: z.object({
    fullName: z.string().min(1),
    headline: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    links: z
      .array(
        z.object({
          label: z.string().min(1),
          url: z.string().min(1)
        })
      )
      .default([])
  }),
  summary: z.object({
    blockId: z.string().min(1).default('sum_01'),
    content: z.string().default('')
  }),
  workExperience: z.array(CvWorkExperienceItemSchema).default([]),
  projects: z.array(CvProjectItemSchema).default([]),
  skills: z.array(CvSkillGroupSchema).default([]),
  education: z.array(CvEducationItemSchema).default([]),
  certifications: z.array(CvCertificationItemSchema).default([]),
  achievements: z.array(CvBulletSchema).default([])
});

export type StructuredCvDocument = z.infer<typeof StructuredCvDocumentSchema>;

export const RecommendationSectionSchema = z.enum([
  'SUMMARY',
  'WORK_EXPERIENCE',
  'PROJECTS',
  'SKILLS',
  'EDUCATION',
  'CERTIFICATIONS',
  'ACHIEVEMENTS',
  'STRUCTURE'
]);

export const RecommendationChangeTypeSchema = z.enum([
  'REWRITE',
  'REORDER',
  'HIGHLIGHT',
  'CLARIFY_MISSING_FACT'
]);

export const RecommendationPrioritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);

export const RecommendationItemSchema = z.object({
  recommendationId: z.string().min(1),
  section: RecommendationSectionSchema,
  targetBlockId: z.string().min(1),
  changeType: RecommendationChangeTypeSchema,
  priority: RecommendationPrioritySchema,
  currentContent: z.string(),
  proposedContent: z.string().min(1),
  rationale: z.string().min(5),
  matchedJobRequirement: z.string().optional(),
  requiresCandidateConfirmation: z.boolean().default(false),
  confirmationPrompt: z.string().optional(),
  groundingEvidenceBlockIds: z.array(z.string()).default([]),
  groundingWarning: z.string().optional()
});

export type RecommendationItem = z.infer<typeof RecommendationItemSchema>;

export const GeneralCvAnalysisSchema = z.object({
  overallQualityScore: z.number().min(0).max(100),
  qualityLevel: z.enum(['EXCELLENT', 'GOOD', 'FAIR', 'NEEDS_WORK']),
  executiveSummary: z.string().min(15),
  sectionAssessments: z.array(
    z.object({
      section: RecommendationSectionSchema,
      completenessScore: z.number().min(0).max(100),
      status: z.enum(['STRONG', 'NEEDS_POLISH', 'NEEDS_IMPROVEMENT', 'MISSING']),
      findings: z.array(z.string())
    })
  ),
  strengths: z.array(z.string()).min(1),
  weaknesses: z.array(z.string()).min(1),
  detectedIssues: z.array(
    z.object({
      issueType: z.enum([
        'SPELLING_GRAMMAR',
        'VAGUE_PHRASING',
        'MISSING_INFO',
        'DUPLICATION',
        'TIMELINE_GAP',
        'FORMATTING'
      ]),
      sourceBlockId: z.string().optional(),
      excerpt: z.string(),
      explanation: z.string()
    })
  ),
  improvementPriorityOrder: z.array(z.string()).default([]),
  recommendations: z.array(RecommendationItemSchema)
});

export type GeneralCvAnalysisResult = z.infer<typeof GeneralCvAnalysisSchema>;

export const REFERENCE_ONLY_DISCLAIMER =
  'Điểm mức độ phù hợp chỉ mang tính chất tham khảo hỗ trợ ứng viên rà soát và hoàn thiện hồ sơ, không phải xác suất trúng tuyển hay cam kết tuyển dụng.';

export const MatchCriterionBreakdownSchema = z
  .object({
    score: z.number().min(0),
    maxScore: z.number().positive(),
    weight: z.number().positive()
  })
  .refine((c) => c.score <= c.maxScore, {
    message: 'score cannot exceed maxScore'
  });

export const CandidateJobMatchSchema = z
  .object({
    matchingScore: z.number().min(0).max(100),
    matchBand: z.enum(['STRONG_MATCH', 'POTENTIAL_MATCH', 'PARTIAL_MATCH', 'LOW_MATCH']),
    disclaimer: z.string().min(10).default(REFERENCE_ONLY_DISCLAIMER),
    scoreBreakdown: z.object({
      technicalSkills: MatchCriterionBreakdownSchema.refine((c) => c.maxScore === 40, {
        message: 'technicalSkills maxScore must be 40'
      }),
      workExperienceAndProjects: MatchCriterionBreakdownSchema.refine((c) => c.maxScore === 30, {
        message: 'workExperienceAndProjects maxScore must be 30'
      }),
      educationAndCertifications: MatchCriterionBreakdownSchema.refine((c) => c.maxScore === 15, {
        message: 'educationAndCertifications maxScore must be 15'
      }),
      softSkillsAndPresentation: MatchCriterionBreakdownSchema.refine((c) => c.maxScore === 15, {
        message: 'softSkillsAndPresentation maxScore must be 15'
      })
    }),
    matchedSkills: z.array(
      z.object({
        skill: z.string().min(1),
        requirementType: z.enum(['REQUIRED', 'PREFERRED']),
        evidenceBlockIds: z.array(z.string()).default([]),
        evidenceNote: z.string()
      })
    ),
    missingOrUnstatedSkills: z.array(
      z.object({
        skill: z.string().min(1),
        requirementType: z.enum(['REQUIRED', 'PREFERRED']),
        gapAnalysis: z.string()
      })
    ),
    relevantExperiences: z.array(
      z.object({
        sourceItemId: z.string().min(1),
        relevanceSummary: z.string()
      })
    ),
    unmetRequirements: z.array(
      z.object({
        requirementText: z.string().min(1),
        isMandatory: z.boolean(),
        reason: z.string()
      })
    ),
    strengthsToHighlight: z.array(z.string()),
    improvementAreas: z.array(z.string()),
    overallExplanation: z.string().min(15)
  })
  .refine(
    (data) => {
      const sum =
        data.scoreBreakdown.technicalSkills.score +
        data.scoreBreakdown.workExperienceAndProjects.score +
        data.scoreBreakdown.educationAndCertifications.score +
        data.scoreBreakdown.softSkillsAndPresentation.score;
      return Math.abs(data.matchingScore - sum) < 0.01;
    },
    {
      message: 'matchingScore must equal the exact sum of all 4 scoreBreakdown components'
    }
  )
  .refine(
    (data) => {
      if (data.matchingScore >= 80) return data.matchBand === 'STRONG_MATCH';
      if (data.matchingScore >= 60) return data.matchBand === 'POTENTIAL_MATCH';
      if (data.matchingScore >= 40) return data.matchBand === 'PARTIAL_MATCH';
      return data.matchBand === 'LOW_MATCH';
    },
    {
      message:
        'matchBand must align with matchingScore thresholds (>=80 STRONG_MATCH, 60-79 POTENTIAL_MATCH, 40-59 PARTIAL_MATCH, <40 LOW_MATCH)'
    }
  )
  .refine(
    (data) => !data.unmetRequirements.some((req) => req.isMandatory) || data.matchingScore < 80,
    {
      message: 'matchingScore cannot be >= 80 when a mandatory requirement is unmet'
    }
  );

export type CandidateJobMatchResult = z.infer<typeof CandidateJobMatchSchema>;

export const JobSpecificOptimizationSchema = z.object({
  targetJobId: z.string().min(1),
  optimizationSummary: z.string().min(10),
  suggestedSectionOrder: z.array(RecommendationSectionSchema).optional(),
  recommendations: z.array(RecommendationItemSchema)
});

export type JobSpecificOptimizationResult = z.infer<typeof JobSpecificOptimizationSchema>;

export const SingleBlockRewriteSchema = z.object({
  proposedContent: z.string().min(3),
  rationale: z.string().min(5),
  requiresCandidateConfirmation: z.boolean().default(false),
  confirmationPrompt: z.string().optional()
});

export type SingleBlockRewriteResult = z.infer<typeof SingleBlockRewriteSchema>;
