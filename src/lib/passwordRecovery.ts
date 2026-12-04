let recoveryInProgress = false;

export function setRecoveryInProgress(inProgress: boolean): void {
  recoveryInProgress = inProgress;
}

export function isRecoveryInProgress(): boolean {
  return recoveryInProgress;
}
