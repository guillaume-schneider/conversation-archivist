/**
 * Evaluates the formula of a ChatGPT widget (« (clients*price).toLocaleString("fr-FR") ») against
 * its state, without running the page's code: numbers, strings, the state's names, arithmetic,
 * comparisons, ?:, Math.round/floor/ceil/min/max/abs and toLocaleString/toFixed. Anything else is
 * refused: the result is then undefined, and the value shown stays as archived.
 *
 * Embedded as is in exported pages (its source is written into them): it must stay
 * self-contained, with no import and nothing from module scope.
 */
export function evaluateDilExpression(source: string, state: Record<string, number>): string | number | boolean | undefined {
  type Value = string | number | boolean | Record<string, unknown>;
  const tokens = source.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_$][\w$]*|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\S/g) ?? [];
  if (tokens.join("").length !== source.replace(/\s+/g, "").length) return undefined;
  let at = 0;
  const peek = () => tokens[at];
  const take = (expected?: string) => {
    const token = tokens[at++];
    if (token === undefined || (expected !== undefined && token !== expected)) throw new Error("dil");
    return token;
  };
  const number = (value: Value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("dil");
    return value;
  };
  const MATH: Record<string, (...values: number[]) => number> = {
    round: Math.round, floor: Math.floor, ceil: Math.ceil, abs: Math.abs, min: Math.min, max: Math.max
  };
  const args = (): Value[] => {
    take("(");
    const list: Value[] = [];
    while (peek() !== ")") {
      list.push(ternary());
      if (peek() === ",") take(",");
      else break;
    }
    take(")");
    return list;
  };
  const primary = (): Value => {
    const token = take();
    if (/^\d/.test(token)) return Number(token);
    if (/^["']/.test(token)) return JSON.parse(token[0] === '"' ? token : '"' + token.slice(1, -1).replace(/"/g, '\\"') + '"') as string;
    if (token === "(") {
      const value = ternary();
      take(")");
      return value;
    }
    if (token === "{") {
      // An options object, for toLocaleString: plain keys and literal values only.
      const object: Record<string, unknown> = {};
      while (peek() !== "}") {
        const key = take().replace(/^["']|["']$/g, "");
        take(":");
        const value = ternary();
        if (typeof value === "object") throw new Error("dil");
        object[key] = value;
        if (peek() === ",") take(",");
        else break;
      }
      take("}");
      return object;
    }
    if (token === "true" || token === "false") return token === "true";
    if (token === "Math") {
      take(".");
      const fn = MATH[take()];
      if (!fn) throw new Error("dil");
      return fn(...args().map(number));
    }
    if (/^[A-Za-z_$]/.test(token) && Object.prototype.hasOwnProperty.call(state, token)) return number(state[token]!);
    throw new Error("dil");
  };
  const postfix = (): Value => {
    let value = primary();
    while (peek() === ".") {
      take(".");
      const method = take();
      const list = args();
      if (method === "toLocaleString") {
        const [locale, options] = list;
        if ((locale !== undefined && typeof locale !== "string") || (options !== undefined && typeof options !== "object")) throw new Error("dil");
        value = number(value).toLocaleString(locale as string | undefined, options as Intl.NumberFormatOptions | undefined);
      } else if (method === "toFixed") {
        value = number(value).toFixed(Math.min(20, Math.max(0, number(list[0] ?? 0))));
      } else throw new Error("dil");
    }
    return value;
  };
  const unary = (): Value => {
    const token = peek();
    if (token === "-") { take(); return -number(unary()); }
    if (token === "+") { take(); return number(unary()); }
    if (token === "!") { take(); return !unary(); }
    return postfix();
  };
  const binary = (next: () => Value, operators: string[], apply: (op: string, a: Value, b: Value) => Value) => (): Value => {
    let value = next();
    while (operators.includes(peek() ?? "")) {
      const op = take();
      value = apply(op, value, next());
    }
    return value;
  };
  const multiplicative = binary(unary, ["*", "/", "%"], (op, a, b) =>
    op === "*" ? number(a) * number(b) : op === "/" ? number(a) / number(b) : number(a) % number(b));
  const additive = binary(multiplicative, ["+", "-"], (op, a, b) => {
    if (op === "-") return number(a) - number(b);
    if (typeof a === "object" || typeof b === "object") throw new Error("dil");
    return typeof a === "number" && typeof b === "number" ? a + b : String(a) + String(b);
  });
  const comparison = binary(additive, ["<", "<=", ">", ">=", "==", "===", "!=", "!=="], (op, a, b) => {
    switch (op) {
      case "<": return number(a) < number(b);
      case "<=": return number(a) <= number(b);
      case ">": return number(a) > number(b);
      case ">=": return number(a) >= number(b);
      case "==": case "===": return a === b;
      default: return a !== b;
    }
  });
  const logical = binary(comparison, ["&&", "||", "??"], (op, a, b) => (op === "&&" ? (a && b) : op === "||" ? (a || b) : (a ?? b)));
  const ternary = (): Value => {
    const condition = logical();
    if (peek() !== "?") return condition;
    take("?");
    const yes = ternary();
    take(":");
    const no = ternary();
    return condition ? yes : no;
  };
  try {
    const value = ternary();
    if (at !== tokens.length || typeof value === "object") return undefined;
    return typeof value === "number" && !Number.isFinite(value) ? undefined : value;
  } catch {
    return undefined;
  }
}
