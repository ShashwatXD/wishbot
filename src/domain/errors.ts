export class AppError extends Error {
  status = 500;
}

export class UserError extends AppError {
  status = 400;
}

export class BusyError extends AppError {
  status = 409;
  constructor() {
    super('Busy: a generation is already running. Wait for it to finish.');
  }
}

export class ApplyError extends AppError {
  status = 400;
}

export class LlmError extends AppError {
  status = 502;
}
