export class AppError extends Error {}

export class CommandOutputLimitError extends AppError {
  constructor() {
    super('GitHub CLI exceeded the output limit.');
  }
}
