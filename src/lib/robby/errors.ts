export class RobbyError extends Error {
  readonly status: number;
  readonly issues?: unknown;

  constructor(message: string, status: number, issues?: unknown) {
    super(message);
    this.name = "RobbyError";
    this.status = status;
    this.issues = issues;
  }
}
