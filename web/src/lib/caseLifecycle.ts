export type ReportStatus =
  | 'Submitted'
  | 'Under review'
  | 'Rejected'
  | 'Valid'
  | 'Forwarded to police'
  | 'Under investigation'
  | 'Closed';

export type UrgencyLevel = 'Critical' | 'High' | 'Medium' | 'Low';

const ALLOWED_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  Submitted: ['Under review'],
  'Under review': ['Valid', 'Rejected'],
  Rejected: ['Under review'],
  Valid: ['Forwarded to police'],
  'Forwarded to police': ['Under investigation', 'Closed'],
  'Under investigation': ['Closed'],
  Closed: [],
};

export function canTransitionStatus(from: ReportStatus, to: ReportStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function calculateUrgencyDueAt(level: UrgencyLevel, fromDate = new Date()): string {
  const hoursByLevel: Record<UrgencyLevel, number> = {
    Critical: 6,
    High: 24,
    Medium: 72,
    Low: 168,
  };

  const due = new Date(fromDate.getTime() + hoursByLevel[level] * 60 * 60 * 1000);
  return due.toISOString();
}

export function getStrikeConsequence(strikeCount: number): {
  status: 'active' | 'warned' | 'suspended' | 'pending_block_review';
  message: string;
} {
  if (strikeCount <= 0) {
    return { status: 'active', message: 'Good standing.' };
  }
  if (strikeCount === 1) {
    return {
      status: 'warned',
      message: 'Warning issued for a suspected false report (1/3 strikes).',
    };
  }
  if (strikeCount === 2) {
    return {
      status: 'suspended',
      message: 'Account suspended for 30 days due to repeated suspected false reports (2/3 strikes).',
    };
  }
  return {
    status: 'pending_block_review',
    message: 'Account flagged for permanent block pending System Admin review (3/3 strikes).',
  };
}
