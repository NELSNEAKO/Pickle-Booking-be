export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code) => new HttpError(400, message, code);
export const unauthorized = (message = 'Please sign in', code) => new HttpError(401, message, code);
export const forbidden = (message = 'Not allowed', code) => new HttpError(403, message, code);
export const notFound = (message = 'Not found', code) => new HttpError(404, message, code);
export const conflict = (message, code) => new HttpError(409, message, code);
export const tooMany = (message, code) => new HttpError(429, message, code);
