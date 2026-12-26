/** Only a dated issue pointer may reach the public baseline commit. */
export function checkApprovalMetadata(receipt, problems) {
  if (receipt.approvedAt && Number.isNaN(Date.parse(receipt.approvedAt)))
    problems.push('approvedAt must be an ISO time');
  const pointer = /^JOV-[1-9]\d*, approval recorded (\d{4}-\d{2}-\d{2})$/;
  const date = pointer.exec(receipt.approvalRecord)?.[1];
  if (
    !date ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  ) {
    problems.push('approvalRecord must be a dated Linear issue reference');
  }
}
