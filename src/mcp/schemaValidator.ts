import type { JsonSchemaObject, JsonSchemaProperty } from './types';

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_RE.test(value.trim());
}

function validateValue(
  schema: JsonSchemaProperty,
  value: unknown,
  path: string,
  errors: string[]
): void {
  if (value === null) {
    if (schema.nullable) return;
    errors.push(`${path} must not be null.`);
    return;
  }

  if (value === undefined) {
    return;
  }

  if (schema.enum && !schema.enum.includes(value as string | number | boolean)) {
    errors.push(`${path} must be one of: ${schema.enum.join(', ')}.`);
    return;
  }

  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') {
        errors.push(`${path} must be a string.`);
        return;
      }
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        errors.push(`${path} must be at least ${schema.minLength} characters.`);
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        errors.push(`${path} must be at most ${schema.maxLength} characters.`);
      }
      break;
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${path} must be a finite ${schema.type}.`);
        return;
      }
      if (schema.type === 'integer' && !Number.isInteger(value)) {
        errors.push(`${path} must be an integer.`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        errors.push(`${path} must be >= ${schema.minimum}.`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        errors.push(`${path} must be <= ${schema.maximum}.`);
      }
      break;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        errors.push(`${path} must be a boolean.`);
      }
      break;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        errors.push(`${path} must be an array.`);
        return;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        errors.push(`${path} must contain at least ${schema.minItems} item(s).`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        errors.push(`${path} must contain at most ${schema.maxItems} item(s).`);
      }
      if (schema.items) {
        value.forEach((item, idx) => {
          validateValue(schema.items!, item, `${path}[${idx}]`, errors);
        });
      }
      break;
    }
    case 'object': {
      if (typeof value !== 'object' || Array.isArray(value)) {
        errors.push(`${path} must be an object.`);
        return;
      }
      const obj = value as Record<string, unknown>;
      const reqFields = schema.required ?? [];
      for (const field of reqFields) {
        if (obj[field] === undefined || obj[field] === null) {
          errors.push(`${path}.${field} is required.`);
        }
      }
      const props = schema.properties ?? {};
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(obj)) {
          if (!Object.prototype.hasOwnProperty.call(props, key)) {
            errors.push(`${path}.${key} is not an allowed property.`);
          }
        }
      }
      for (const [key, propSchema] of Object.entries(props)) {
        if (obj[key] !== undefined) {
          validateValue(propSchema, obj[key], `${path}.${key}`, errors);
        }
      }
      break;
    }
    default:
      break;
  }
}

export function validateJsonSchema(
  schema: JsonSchemaObject,
  input: unknown
): { ok: true; value: Record<string, unknown> } | { ok: false; errors: string[] } {
  const normalizedInput = input === undefined || input === null ? {} : input;
  if (typeof normalizedInput !== 'object' || Array.isArray(normalizedInput)) {
    return { ok: false, errors: ['arguments must be a JSON object.'] };
  }

  const errors: string[] = [];
  validateValue(schema, normalizedInput, 'arguments', errors);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: normalizedInput as Record<string, unknown> };
}
