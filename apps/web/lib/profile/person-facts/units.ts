import {
  getPersonFactField,
  type PersonFactUnit,
  type PersonFactValue,
  SIZE_SYSTEMS,
} from './registry';

const MM_PER_INCH = 25.4;
const G_PER_POUND = 453.59237;

export function validatePersonFact(
  key: string,
  value: unknown
): PersonFactValue {
  const field = getPersonFactField(key);
  const invalid = () => new RangeError(`Invalid ${field.label}`);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  const record = value as Record<string, unknown>;
  const validText = (entry: unknown, max: number): entry is string =>
    typeof entry === 'string' && entry.trim().length > 0 && entry.length <= max;

  switch (field.kind) {
    case 'length':
    case 'mass': {
      const amount = record[field.kind === 'length' ? 'mm' : 'g'];
      if (
        typeof amount !== 'number' ||
        !Number.isInteger(amount) ||
        amount < field.min ||
        amount > field.max
      ) {
        throw invalid();
      }
      return field.kind === 'length' ? { mm: amount } : { g: amount };
    }
    case 'date': {
      const { date, monthDayOnly } = record;
      if (
        typeof date !== 'string' ||
        typeof monthDayOnly !== 'boolean' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        date < field.min ||
        date > field.max
      )
        throw invalid();
      const parsed = new Date(date);
      if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date
      )
        throw invalid();
      return { date, monthDayOnly };
    }
    case 'size': {
      const system = SIZE_SYSTEMS.find(
        candidate => candidate === record.system
      );
      if (!system || !validText(record.value, field.maxLength)) throw invalid();
      return { system, value: record.value.trim() };
    }
    case 'text': {
      if (!validText(record.text, field.maxLength)) throw invalid();
      const text = record.text.trim();
      if (field.pattern && !field.pattern.test(text)) throw invalid();
      return { text };
    }
    case 'list': {
      const items = record.items;
      if (
        !Array.isArray(items) ||
        items.length === 0 ||
        items.length > field.maxItems
      )
        throw invalid();
      return {
        items: Array.from(items, (item: unknown) => {
          if (!validText(item, field.maxLength)) throw invalid();
          return item.trim();
        }),
      };
    }
    case 'enum': {
      const option = field.options.find(
        candidate => candidate === record.value
      );
      if (!option) throw invalid();
      return { value: option };
    }
  }
}

export function parsePersonFact(
  key: string,
  input: string | string[],
  options: {
    unit?: PersonFactUnit;
    sizeSystem?: (typeof SIZE_SYSTEMS)[number];
    monthDayOnly?: boolean;
  } = {}
): PersonFactValue {
  const field = getPersonFactField(key);
  if (field.kind === 'list') {
    return validatePersonFact(key, {
      items: typeof input === 'string' ? input.split(/\r?\n/) : input,
    });
  }
  if (typeof input !== 'string')
    throw new TypeError(`Expected text for ${field.label}`);
  const text = input.trim();
  const unit = options.unit ?? 'imperial';
  switch (field.kind) {
    case 'length': {
      const feet = /^(\d+)\s*['′]\s*(?:(\d+(?:\.\d+)?)\s*["″]?)?$/.exec(text);
      if (feet) {
        const inches = Number(feet[2] ?? 0);
        if (inches >= 12) throw new RangeError(`Invalid ${field.label}`);
        return validatePersonFact(key, {
          mm: Math.round((Number(feet[1]) * 12 + inches) * MM_PER_INCH),
        });
      }
      const amount = /^(\d+(?:\.\d+)?)\s*(mm|cm|m|in|["″])?$/i.exec(text);
      const suffix =
        amount?.[2]?.toLowerCase() ?? (unit === 'imperial' ? 'in' : 'cm');
      const multiplier =
        suffix === 'mm'
          ? 1
          : suffix === 'cm'
            ? 10
            : suffix === 'm'
              ? 1000
              : MM_PER_INCH;
      return validatePersonFact(key, {
        mm: Math.round(Number(amount?.[1]) * multiplier),
      });
    }
    case 'mass': {
      const amount = /^(\d+(?:\.\d+)?)\s*(g|kg|lbs?)?$/i.exec(text);
      const suffix =
        amount?.[2]?.toLowerCase() ?? (unit === 'imperial' ? 'lb' : 'kg');
      const multiplier =
        suffix === 'g' ? 1 : suffix === 'kg' ? 1000 : G_PER_POUND;
      return validatePersonFact(key, {
        g: Math.round(Number(amount?.[1]) * multiplier),
      });
    }
    case 'size': {
      const match = /^(US|UK|EU|IT)\s+(.+)$/i.exec(text);
      return validatePersonFact(key, {
        value: match?.[2] ?? text,
        system: match?.[1]?.toUpperCase() ?? options.sizeSystem,
      });
    }
    case 'date':
      return validatePersonFact(key, {
        date: text,
        monthDayOnly: options.monthDayOnly ?? false,
      });
    case 'text':
      return validatePersonFact(key, { text });
    case 'enum':
      return validatePersonFact(key, { value: text });
  }
}

export function formatPersonFact(
  key: string,
  value: PersonFactValue,
  unit: PersonFactUnit
): { primary: string; secondary: string | null } {
  const field = getPersonFactField(key);
  function measurements(imperial: string, metric: string) {
    return unit === 'imperial'
      ? { primary: imperial, secondary: metric }
      : { primary: metric, secondary: imperial };
  }
  if ('mm' in value) {
    const inches = Math.round(value.mm / MM_PER_INCH);
    const imperial =
      field.kind === 'length' && field.feet
        ? `${Math.floor(inches / 12)}'${inches % 12}"`
        : `${Number((value.mm / MM_PER_INCH).toFixed(1))}"`;
    return measurements(imperial, String(Math.round(value.mm / 10)));
  }
  if ('g' in value) {
    return measurements(
      `${Number((value.g / G_PER_POUND).toFixed(1))} lb`,
      `${Number((value.g / 1000).toFixed(1))} kg`
    );
  }
  if ('system' in value)
    return { primary: `${value.system} ${value.value}`, secondary: null };
  if ('date' in value) {
    return {
      primary: value.monthDayOnly ? value.date.slice(-5) : value.date,
      secondary: null,
    };
  }
  if ('items' in value)
    return { primary: value.items.join(', '), secondary: null };
  return {
    primary: 'text' in value ? value.text : value.value,
    secondary: null,
  };
}
