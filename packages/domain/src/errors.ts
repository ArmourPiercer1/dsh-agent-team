export const DOMAIN_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_STATE: 'INVALID_STATE',
  FORBIDDEN: 'FORBIDDEN',
  MEMBER_NOT_FOUND: 'MEMBER_NOT_FOUND',
  MEMBER_EXISTS: 'MEMBER_EXISTS',
  UNKNOWN_TEMPLATE: 'UNKNOWN_TEMPLATE',
  LIMIT_REACHED: 'LIMIT_REACHED',
  WORK_EXISTS: 'WORK_EXISTS',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  ACTIVE_WORK: 'ACTIVE_WORK',
  WORK_NOT_ACTIVE: 'WORK_NOT_ACTIVE',
} as const);

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[keyof typeof DOMAIN_ERROR_CODES];

export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string = code) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
