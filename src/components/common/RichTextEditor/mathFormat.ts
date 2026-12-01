const FRACTION_STYLE =
  'display:inline-grid;vertical-align:middle;text-align:center;line-height:1.15;margin:0 3px;';

interface MathOperand {
  start: number;
  end: number;
  value: string;
}

export function formatMathExpression(expression: string): string {
  const normalizedExpression = normalizeMathNotation(expression);
  const slashIndex = findTopLevelSlash(normalizedExpression);
  if (slashIndex >= 0) {
    const numerator = parseMathOperandBefore(normalizedExpression, slashIndex);
    const denominator = parseMathOperandAfter(normalizedExpression, slashIndex);
    if (numerator && denominator) {
      return `${formatMathExpression(normalizedExpression.slice(0, numerator.start))}<span class="math-fraction" style="${FRACTION_STYLE}"><span style="border-bottom:1px solid currentColor;padding:0 3px;">${formatMathExpression(numerator.value)}</span><span style="padding:0 3px;">${formatMathExpression(denominator.value)}</span></span>${formatMathExpression(normalizedExpression.slice(denominator.end))}`;
    }
  }
  return formatRootFunctions(normalizedExpression);
}

export function normalizeMathNotation(text: string): string {
  return text.replace(
    /(^|[^A-Za-z0-9_])([A-Za-z])(\d+)\/(\d+)(?=$|[^A-Za-z0-9_])/g,
    '$1$2^($3/$4)',
  );
}

function findTopLevelSlash(text: string): number {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') depth = Math.max(0, depth - 1);
    if (text[index] === '/' && depth === 0) return index;
  }
  return -1;
}

function parseMathOperandBefore(text: string, slashIndex: number): MathOperand | null {
  let end = slashIndex;
  while (end > 0 && /\s/.test(text[end - 1])) end -= 1;
  if (end === 0) return null;

  if (text[end - 1] === ')') {
    const openIndex = findOpeningParenthesis(text, end - 1);
    if (openIndex < 0) return null;
    const functionName = /([A-Za-z][A-Za-z0-9_]*)$/.exec(text.slice(0, openIndex));
    const start = functionName
      ? openIndex - functionName[1].length
      : openIndex;
    if (start > 0 && /[A-Za-z0-9]/.test(text[start - 1])) return null;
    return {
      start,
      end,
      value: functionName
        ? text.slice(start, end)
        : text.slice(openIndex + 1, end - 1),
    };
  }

  let start = end;
  while (start > 0 && /[A-Za-z0-9□]/.test(text[start - 1])) start -= 1;
  const value = text.slice(start, end);
  if (!/^(?:[0-9]+|[A-Za-z□])$/.test(value)) return null;
  if (start > 0 && /[A-Za-z0-9/]/.test(text[start - 1])) return null;
  return { start, end, value };
}

function parseMathOperandAfter(text: string, slashIndex: number): MathOperand | null {
  let start = slashIndex + 1;
  while (start < text.length && /\s/.test(text[start])) start += 1;
  if (start >= text.length) return null;

  const functionName = /^([A-Za-z][A-Za-z0-9_]*)\(/.exec(text.slice(start));
  const openIndex = functionName
    ? start + functionName[1].length
    : text[start] === '('
      ? start
      : -1;
  if (openIndex >= 0) {
    const closeIndex = findClosingParenthesis(text, openIndex);
    if (closeIndex < 0) return null;
    const end = closeIndex + 1;
    if (text[end] && /[A-Za-z0-9/]/.test(text[end])) return null;
    return {
      start,
      end,
      value: functionName
        ? text.slice(start, end)
        : text.slice(openIndex + 1, closeIndex),
    };
  }

  let end = start;
  while (end < text.length && /[A-Za-z0-9□]/.test(text[end])) end += 1;
  const value = text.slice(start, end);
  if (!/^(?:[0-9]+|[A-Za-z□])$/.test(value)) return null;
  if (text[end] && /[A-Za-z0-9/]/.test(text[end])) return null;
  return { start, end, value };
}

function findOpeningParenthesis(text: string, closeIndex: number): number {
  let depth = 0;
  for (let index = closeIndex; index >= 0; index -= 1) {
    if (text[index] === ')') depth += 1;
    if (text[index] === '(') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function findClosingParenthesis(text: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function formatSimpleMathText(text: string): string {
  return escapeHtml(text)
    .replace(
      /(\([^()\n]+\)|[A-Za-z0-9])\^(?:\{([^{}\n]+)\}|\(([^()\n]+)\)|(-?[A-Za-z0-9]+))/g,
      (_match, base: string, braced: string, parenthesized: string, simple: string) =>
        `${base}<sup>${braced || parenthesized || simple}</sup>`,
    )
    .replace(
      /(\([^()\n]+\)|[A-Za-z0-9])_(?:\{([^{}\n]+)\}|\(([^()\n]+)\)|(-?[A-Za-z0-9]+))/g,
      (_match, base: string, braced: string, parenthesized: string, simple: string) =>
        `${base}<sub>${braced || parenthesized || simple}</sub>`,
    );
}

function formatRootFunctions(text: string): string {
  const rootPattern = /(?:sqrt|root)\(/gi;
  const match = rootPattern.exec(text);
  if (!match) return formatSimpleMathText(text);

  const openIndex = rootPattern.lastIndex - 1;
  const closeIndex = findClosingParenthesis(text, openIndex);
  if (closeIndex < 0) return formatSimpleMathText(text);

  const argument = text.slice(openIndex + 1, closeIndex);
  let rootHtml: string;
  if (match[0].toLowerCase() === 'sqrt(') {
    rootHtml = `<span class="math-square-root" style="display:inline-flex;align-items:flex-start;vertical-align:middle;"><span style="font-size:1.25em;line-height:1;">√</span><span style="border-top:1px solid currentColor;padding:0 2px;">${formatMathExpression(argument)}</span></span>`;
  } else {
    const separator = argument.indexOf(',');
    if (separator < 0) return formatSimpleMathText(text);
    const index = argument.slice(0, separator).trim();
    const radicand = argument.slice(separator + 1).trim();
    rootHtml = `<span class="math-nth-root" style="display:inline-flex;align-items:flex-start;vertical-align:middle;"><sup style="font-size:.65em;line-height:1;margin-right:-.15em;">${formatMathExpression(index)}</sup><span style="display:inline-flex;align-items:flex-start;"><span style="font-size:1.25em;line-height:1;">√</span><span style="border-top:1px solid currentColor;padding:0 2px;">${formatMathExpression(radicand)}</span></span></span>`;
  }

  return `${formatMathExpression(text.slice(0, match.index))}${rootHtml}${formatMathExpression(text.slice(closeIndex + 1))}`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] ?? character;
  });
}
