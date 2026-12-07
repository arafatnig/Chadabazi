export interface SimulatedPoliceUpdate {
  policeReferenceNo: string;
  stage: string;
  expectedDays: number;
  details: string;
  recommendedReportStatus: 'Forwarded to police' | 'Under investigation' | 'Closed';
  updatedAt: string;
}

const SIMULATED_STAGES: Array<{
  stage: string;
  expectedDays: number;
  details: string;
  recommendedReportStatus: 'Forwarded to police' | 'Under investigation' | 'Closed';
}> = [
  {
    stage: 'GD / Complaint Logged at Local Thana',
    expectedDays: 14,
    details: 'Case dossier received from Anti-Extortion Desk and assigned a tracking number.',
    recommendedReportStatus: 'Forwarded to police',
  },
  {
    stage: 'Preliminary Field Verification',
    expectedDays: 10,
    details: 'Investigating Officer assigned to verify location, witness accounts, and evidence hashes.',
    recommendedReportStatus: 'Under investigation',
  },
  {
    stage: 'Active Investigation & Suspect Identification',
    expectedDays: 7,
    details: 'Evidence corroborated; local surveillance and suspect verification underway.',
    recommendedReportStatus: 'Under investigation',
  },
  {
    stage: 'Enforcement Action Taken / Charge Sheet Filed',
    expectedDays: 0,
    details: 'Legal action initiated under the Bangladesh Penal Code (Extortion). Case closed on platform.',
    recommendedReportStatus: 'Closed',
  },
];

export function fetchNextSimulatedPoliceUpdate(
  reportId: string,
  existingUpdateCount: number
): SimulatedPoliceUpdate {
  const shortRef = reportId.replace(/-/g, '').slice(0, 8).toUpperCase();
  const stageIndex = Math.min(existingUpdateCount, SIMULATED_STAGES.length - 1);
  const template = SIMULATED_STAGES[stageIndex];

  return {
    policeReferenceNo: `BD-EXT-${shortRef}`,
    stage: template.stage,
    expectedDays: template.expectedDays,
    details: `[Ref: BD-EXT-${shortRef}] ${template.details}`,
    recommendedReportStatus: template.recommendedReportStatus,
    updatedAt: new Date().toISOString(),
  };
}
