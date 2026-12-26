/** Validate the public fields before a baseline commit can use the pointer. */
export function approvalRecordProblems(receipt) {
  const problems = [];
  for (const field of [
    'approvedBy',
    'approvedAt',
    'approvalRecord',
    'answer',
  ]) {
    if (typeof receipt[field] !== 'string' || !receipt[field].trim())
      problems.push(`${field} is required`);
  }
  // Only the issue and record date may reach the public baseline commit.
  if (
    typeof receipt.approvalRecord === 'string' &&
    receipt.approvalRecord.trim()
  ) {
    const date = /^JOV-[1-9]\d*, approval recorded (\d{4}-\d{2}-\d{2})$/.exec(
      receipt.approvalRecord
    )?.[1];
    if (
      !date ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    ) {
      problems.push(
        'approvalRecord must be JOV-<number>, approval recorded YYYY-MM-DD'
      );
    }
  }
  if (receipt.approvedAt && Number.isNaN(Date.parse(receipt.approvedAt)))
    problems.push('approvedAt must be an ISO time');
  return problems;
}
