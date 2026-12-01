/**
 * Stable error surface of `@wae/open-pdf`.
 *
 * Codes are contract, not prose: callers compare them, localize around them and
 * never parse the message. Each code also freezes its parameter shape, so a
 * payload is either a typed object for that code or is withheld entirely.
 */

/** Every stable code this package may report. */
export const errorCodes = [
    'session/argument-invalid',
    'format/invalid',
    'format/unsupported',
    'io/read',
    'io/write',
    'io/exists',
    'capability/not-implemented',
    'binding/failure',
] as const;

/** Union of {@link errorCodes}. */
export type OpenPdfErrorCode = (typeof errorCodes)[number];

/** Frozen parameter shape of each stable code, mirroring the Rust contract. */
export interface ErrorParamsByCode {
    readonly 'session/argument-invalid': {
        readonly reason: string;
        readonly pages?: string;
        readonly arg?: string;
        readonly with?: string;
    };
    readonly 'format/invalid': { readonly reason: string };
    readonly 'format/unsupported': { readonly reason: string };
    readonly 'io/read': { readonly path: string; readonly kind: string };
    readonly 'io/write': { readonly path: string };
    readonly 'io/exists': { readonly path: string };
    readonly 'capability/not-implemented': { readonly feature: string };
    readonly 'binding/failure': { readonly reason: string; readonly code?: string };
}

/** Per-code machine branch: the code and its frozen payload travel together. */
export type OpenPdfFailure = {
    [Code in OpenPdfErrorCode]: { readonly code: Code; readonly params: ErrorParamsByCode[Code] };
}[OpenPdfErrorCode];

/** Optional locators carried by a failure. */
export interface OpenPdfErrorDetails {
    /** File or format involved in the failure. */
    readonly path?: string;
    /** Operation name, e.g. `merge`, `split` or `extractText`. */
    readonly feature?: string;
}

/**
 * Parameters exposed on {@link OpenPdfError}: one of the frozen per-code shapes,
 * or an empty map when a payload was withheld.
 */
export type OpenPdfErrorParams = ErrorParamsByCode[OpenPdfErrorCode] | Readonly<Record<string, never>>;

/** Options accepted by {@link OpenPdfError}. */
export interface OpenPdfErrorOptions {
    readonly recoverable?: boolean;
    readonly details?: OpenPdfErrorDetails;
    readonly cause?: unknown;
}

const knownCodes = new Set<string>(errorCodes);

interface ParamShape {
    readonly required: readonly string[];
    readonly optional?: readonly string[];
}

const paramShapes: Readonly<Record<OpenPdfErrorCode, ParamShape>> = {
    'session/argument-invalid': { required: ['reason'], optional: ['pages', 'arg', 'with'] },
    'format/invalid': { required: ['reason'] },
    'format/unsupported': { required: ['reason'] },
    'io/read': { required: ['path', 'kind'] },
    'io/write': { required: ['path'] },
    'io/exists': { required: ['path'] },
    'capability/not-implemented': { required: ['feature'] },
    'binding/failure': { required: ['reason'], optional: ['code'] },
};

/**
 * Strictly parses a code's payload against its frozen shape.
 *
 * Returns `undefined` for an unknown code, a non-object, a missing key, an
 * extra key or a key of the wrong type, so a malformed payload is refused
 * instead of leaking through as unchecked data.
 */
export function parseErrorParams(code: string, payload: unknown): ErrorParamsByCode[OpenPdfErrorCode] | undefined {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        return undefined;
    }
    const shape = paramShapes[code as OpenPdfErrorCode];
    if (shape === undefined) {
        return undefined;
    }
    const record = payload as Record<string, unknown>;
    const allowed = new Set<string>([...shape.required, ...(shape.optional ?? [])]);
    for (const key of Object.keys(record)) {
        if (!allowed.has(key)) {
            return undefined;
        }
    }
    for (const key of shape.required) {
        if (typeof record[key] !== 'string') {
            return undefined;
        }
    }
    for (const key of shape.optional ?? []) {
        if (record[key] !== undefined && typeof record[key] !== 'string') {
            return undefined;
        }
    }
    return Object.freeze({ ...record }) as ErrorParamsByCode[OpenPdfErrorCode];
}

/**
 * Normalizes a payload for rendering: a valid shape is kept, anything else
 * degrades to an empty map so copy falls back to the binding text.
 */
export function normalizeErrorParams(code: string, payload: unknown): OpenPdfErrorParams {
    return parseErrorParams(code, payload) ?? {};
}

/** Extra locators an `session/argument-invalid` payload may carry. */
export interface OpenPdfArgumentDetails {
    /** Page selection the request carried, such as `1-3,5`. */
    readonly pages?: string;
    /** Argument name that was rejected. */
    readonly arg?: string;
    /** Conflicting argument the request also carried. */
    readonly with?: string;
}

/** How an inbound wire failure classifies before it becomes an error. */
type WireResolution =
    | { readonly kind: 'known'; readonly code: OpenPdfErrorCode; readonly params: OpenPdfErrorParams }
    | { readonly kind: 'unknown-code'; readonly code: string | null }
    | { readonly kind: 'malformed'; readonly code: OpenPdfErrorCode };

/**
 * Classifies one inbound code and payload.
 *
 * A known code with a matching payload is `known`. A code outside the contract
 * stays `unknown-code`, never dressed up as a known code. A known code whose
 * payload breaks the frozen shape is `malformed`. Only {@link OpenPdfError.fromWire}
 * turns a resolution into an instance, so no caller supplies a code of its own.
 */
function resolveWire(code: unknown, payload: unknown): WireResolution {
    if (typeof code !== 'string') {
        return { kind: 'unknown-code', code: null };
    }
    if (!knownCodes.has(code)) {
        return { kind: 'unknown-code', code };
    }
    const parsed = parseErrorParams(code, payload);
    if (parsed === undefined) {
        return { kind: 'malformed', code: code as OpenPdfErrorCode };
    }
    return { kind: 'known', code: code as OpenPdfErrorCode, params: parsed };
}

/** Every failure thrown or rejected by this package. */
export class OpenPdfError extends Error {
    /** The code and its frozen payload, as a discriminated union. */
    readonly failure: OpenPdfFailure;
    /** Whether retrying with different input or state can succeed. */
    readonly recoverable: boolean;
    /** Optional locators. */
    readonly details: OpenPdfErrorDetails;

    /** Only the factories and {@link NotImplementedError} may build one. */
    protected constructor(failure: OpenPdfFailure, message: string, options: OpenPdfErrorOptions = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'OpenPdfError';
        this.failure = failure;
        this.recoverable = options.recoverable ?? false;
        this.details = Object.freeze({ ...options.details });
    }

    /** Stable, comparable code. */
    get code(): OpenPdfErrorCode {
        return this.failure.code;
    }

    /** Frozen parameters of {@link code}. */
    get params(): OpenPdfErrorParams {
        return this.failure.params;
    }

    /**
     * Wraps one failure reported by the native binding.
     *
     * The code decides the branch: a known code is validated against its frozen
     * payload, a code outside the contract stays an independent unknown branch,
     * and a payload that breaks its shape is malformed. Both of the latter land
     * on the structured `binding/failure` code while keeping the original code
     * and text as payload, so no branch depends on prose.
     */
    static fromWire(
        code: unknown,
        message: string,
        payload?: unknown,
        options: OpenPdfErrorOptions = {},
    ): OpenPdfError {
        const resolved = resolveWire(code, payload);
        let failure: OpenPdfFailure;
        if (resolved.kind === 'known') {
            failure = { code: resolved.code, params: resolved.params } as OpenPdfFailure;
        } else if (resolved.code === null) {
            failure = { code: 'binding/failure', params: { reason: message } };
        } else {
            failure = { code: 'binding/failure', params: { reason: message, code: resolved.code } };
        }
        return new OpenPdfError(failure, renderErrorCopy(failure.code, failure.params, message), options);
    }

    /** A local request whose input violates the declared contract. */
    static argumentInvalid(
        reason: string,
        extra: OpenPdfArgumentDetails = {},
        options: OpenPdfErrorOptions = {},
    ): OpenPdfError {
        const params: ErrorParamsByCode['session/argument-invalid'] = { reason, ...extra };
        return new OpenPdfError({ code: 'session/argument-invalid', params }, reason, options);
    }

    /** The input is not a PDF this build can read. */
    static formatInvalid(reason: string, options: OpenPdfErrorOptions = {}): OpenPdfError {
        return new OpenPdfError({ code: 'format/invalid', params: { reason } }, reason, options);
    }

    /** The request names a format or feature this build does not carry. */
    static formatUnsupported(reason: string, options: OpenPdfErrorOptions = {}): OpenPdfError {
        return new OpenPdfError({ code: 'format/unsupported', params: { reason } }, reason, options);
    }

    /** Reading a file failed; the OS error kind travels with the code. */
    static ioRead(
        path: string,
        kind: string,
        message: string,
        options: OpenPdfErrorOptions = {},
    ): OpenPdfError {
        return new OpenPdfError({ code: 'io/read', params: { path, kind } }, message, options);
    }

    /** Publishing a file failed. */
    static ioWrite(path: string, message: string, options: OpenPdfErrorOptions = {}): OpenPdfError {
        return new OpenPdfError({ code: 'io/write', params: { path } }, message, options);
    }

    /** The target is present and overwrite was not granted. */
    static ioExists(path: string, message: string, options: OpenPdfErrorOptions = {}): OpenPdfError {
        return new OpenPdfError(
            { code: 'io/exists', params: { path } },
            message,
            { ...options, details: { ...options.details, path } },
        );
    }

    /** A declared capability is not wired in this build. */
    static notImplemented(
        feature: string,
        message = `\`${feature}\` needs the native OpenPDF addon`,
        options: OpenPdfErrorOptions = {},
    ): OpenPdfError {
        return new OpenPdfError(
            { code: 'capability/not-implemented', params: { feature } },
            message,
            { ...options, details: { ...options.details, feature } },
        );
    }

    /** A local failure outside the native contract, kept structured. */
    static bindingFailure(reason: string, options: OpenPdfErrorOptions = {}): OpenPdfError {
        return new OpenPdfError(
            { code: 'binding/failure', params: { reason } },
            renderErrorCopy('binding/failure', { reason }, reason),
            options,
        );
    }
}

/** Reported when the native addon is not installed. */
export class NotImplementedError extends OpenPdfError {
    constructor(feature: string, message = `\`${feature}\` needs the native OpenPDF addon`) {
        super(
            { code: 'capability/not-implemented', params: { feature } },
            message,
            { recoverable: false, details: { feature } },
        );
        this.name = 'NotImplementedError';
    }
}

/** Narrows an unknown thrown value to {@link OpenPdfError}. */
export function isOpenPdfError(value: unknown): value is OpenPdfError {
    return value instanceof OpenPdfError;
}

/**
 * Product copy for each stable code.
 *
 * Failures built by the product surface carry machine-readable `params`
 * (`io/exists` names the blocked `path`; `session/argument-invalid` names the
 * `reason`, plus `pages`, `arg` or `with` for the rejected selection), so these
 * templates render localized copy from them. Failures without a matching
 * payload — text produced upstream — keep the binding's own text; the
 * machine-readable `code` is what the contract guarantees, and it never depends
 * on locale.
 */
const messageCatalog: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    en: {
        'session/argument-invalid': 'the request was rejected: {reason}',
        'format/invalid': 'the input is invalid: {reason}',
        'format/unsupported': 'the request is not supported: {reason}',
        'io/read': 'could not read `{path}` ({kind})',
        'io/write': 'could not publish `{path}`',
        'io/exists': '`{path}` already exists; pass overwrite to replace it',
        'capability/not-implemented': 'the `{feature}` capability is not implemented yet',
        'binding/failure': 'the native binding reported a failure: {reason}',
    },
    'zh-CN': {
        'session/argument-invalid': '请求被拒绝：{reason}',
        'format/invalid': '输入无效：{reason}',
        'format/unsupported': '该请求不受支持：{reason}',
        'io/read': '无法读取 `{path}`（{kind}）',
        'io/write': '无法发布 `{path}`',
        'io/exists': '`{path}` 已存在；传入 overwrite 以替换',
        'capability/not-implemented': '`{feature}` 能力尚未实现',
        'binding/failure': '原生绑定返回了失败：{reason}',
    },
};

let currentLocale = 'en';

/** Selects the locale used to render error copy; `zh*` maps to `zh-CN`. */
export function setErrorLocale(tag: string): void {
    currentLocale = tag.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

/**
 * Renders the product copy for a code and its params.
 *
 * Unknown codes, missing params and missing translations fall back to the
 * binding's own text, so a replaced or removed native message never changes
 * which branch a caller takes: that branch is decided by `code`.
 */
export function renderErrorCopy(code: string, params: OpenPdfErrorParams, fallback: string): string {
    const template = messageCatalog[currentLocale]?.[code];
    if (template === undefined) {
        return fallback;
    }
    let complete = true;
    const bag: Readonly<Record<string, unknown>> = params;
    const rendered = template.replace(/\{(\w+)\}/g, (match, key: string) => {
        if (bag[key] === undefined) {
            complete = false;
            return match;
        }
        return String(bag[key]);
    });
    return complete ? rendered : fallback;
}
