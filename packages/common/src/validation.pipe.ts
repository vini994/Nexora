import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { AppException } from './app.exception';

interface ValidationDetail {
  field: string;
  constraints: string[];
}

function flattenValidationErrors(errors: ValidationError[], parentPath = ''): ValidationDetail[] {
  const result: ValidationDetail[] = [];

  for (const err of errors) {
    const field = parentPath ? `${parentPath}.${err.property}` : err.property;
    if (err.constraints) {
      result.push({
        field,
        constraints: Object.values(err.constraints),
      });
    }
    if (err.children && err.children.length > 0) {
      result.push(...flattenValidationErrors(err.children, field));
    }
  }

  return result;
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: {
      enableImplicitConversion: true,
    },
    exceptionFactory: (errors: ValidationError[]) => {
      const details = flattenValidationErrors(errors);
      return new AppException(
        'Invalid request',
        'VALIDATION_ERROR',
        HttpStatus.BAD_REQUEST,
        details,
      );
    },
  });
}
