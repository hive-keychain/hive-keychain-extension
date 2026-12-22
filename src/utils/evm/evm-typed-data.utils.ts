import type { MessageTypes, TypedMessage } from '@metamask/eth-sig-util';

type Eip712Message = TypedMessage<MessageTypes> & { primaryType: string };

const INVALID_TYPED_DATA = 'Invalid typed data';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const validateField = (
  type: string,
  value: unknown,
  types: Record<string, unknown>,
): void => {
  // eth-sig-util coerces bool with Boolean(value), so even "false" signs true.
  if (type === 'bool') {
    if (typeof value !== 'boolean') {
      throw new Error('Invalid typed data: expected a boolean');
    }
    return;
  }

  if (type.endsWith(']')) {
    const index = type.lastIndexOf('[');
    if (index < 1 || !Array.isArray(value)) {
      throw new Error(INVALID_TYPED_DATA);
    }
    const elementType = type.slice(0, index);
    for (const item of value) {
      validateField(elementType, item, types);
    }
    return;
  }

  // V4 permits null references at the end of a recursive struct.
  if (value != null && Object.prototype.hasOwnProperty.call(types, type)) {
    validateStruct(types[type], value, types);
  }
};

const validateStruct = (
  fields: unknown,
  value: unknown,
  types: Record<string, unknown>,
): void => {
  if (!Array.isArray(fields) || !isRecord(value)) {
    throw new Error(INVALID_TYPED_DATA);
  }
  const names = new Set<string>();
  for (const field of fields) {
    if (
      !isRecord(field) ||
      typeof field.name !== 'string' ||
      typeof field.type !== 'string' ||
      names.has(field.name)
    ) {
      throw new Error(INVALID_TYPED_DATA);
    }
    names.add(field.name);
    validateField(field.type, value[field.name], types);
  }
};

const parseEip712Message = (input: unknown): Eip712Message => {
  let data: unknown = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      throw new Error(INVALID_TYPED_DATA);
    }
  }
  if (
    !isRecord(data) ||
    !isRecord(data.types) ||
    typeof data.primaryType !== 'string'
  ) {
    throw new Error(INVALID_TYPED_DATA);
  }
  const { types, primaryType, message, domain } = data;
  validateStruct(types[primaryType], message, types);
  if (types.EIP712Domain !== undefined) {
    validateStruct(types.EIP712Domain, domain ?? {}, types);
  }
  return data as Eip712Message;
};

export const EvmTypedDataUtils = { parseEip712Message };
